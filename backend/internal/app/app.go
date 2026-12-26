package app

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"time"

	"privatechat/internal/auth"
	"privatechat/internal/config"
	pdb "privatechat/internal/platform/db"

	"github.com/gin-gonic/gin"
	"github.com/minio/minio-go/v7"
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"
)

type App struct {
	cfg       config.Config
	db        *gorm.DB
	redis     *redis.Client
	storage   *minio.Client
	files     *fileManager
	presence  *presenceService
	jwt       *auth.JWTManager
	hub       *Hub
	relations relationAuthorizer
	city      cityResolver
	calls     *callManager
	loc       *time.Location
	router    *gin.Engine
}

func NewApp() (*App, error) {
	cfg := config.Load()
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	if err := configureGinMode(cfg.GinMode); err != nil {
		return nil, err
	}

	loc, err := time.LoadLocation(cfg.TimeZone)
	if err != nil {
		loc = time.Local
	}

	db, err := pdb.OpenPostgres(cfg)
	if err != nil {
		return nil, err
	}

	rdb := redis.NewClient(&redis.Options{
		Addr:     cfg.RedisAddr,
		Password: cfg.RedisPassword,
		DB:       0,
	})
	if err := rdb.Ping(context.Background()).Err(); err != nil {
		return nil, fmt.Errorf("redis ping failed: %w", err)
	}

	storageClient, err := pdb.NewObjectStorageClient(cfg)
	if err != nil {
		return nil, err
	}
	if err := pdb.EnsureBucket(context.Background(), storageClient, cfg.StorageBucket); err != nil {
		return nil, err
	}

	fileManager := newFileManager(
		gormFileRepository{db: db},
		minioFileStorage{
			client: storageClient,
			bucket: cfg.StorageBucket,
			prefix: cfg.ObjectStoragePrefix,
		},
	)
	presence := newPresenceService(
		gormLastSeenRepository{db: db},
		redisLastSeenThrottle{client: rdb},
	)
	app := &App{
		cfg:       cfg,
		db:        db,
		redis:     rdb,
		storage:   storageClient,
		files:     fileManager,
		presence:  presence,
		jwt:       auth.NewJWTManager(cfg.JWTSecret, cfg.JWTAbsoluteExpiration),
		hub:       NewHub(),
		relations: newRelationAuthorizer(db),
		city:      newIP2RegionCityResolver(cfg.IP2RegionV4XDBPath, cfg.IP2RegionV6XDBPath),
		loc:       loc,
	}
	router, err := app.routes()
	if err != nil {
		return nil, err
	}
	app.calls = newCallManager(
		newRedisCallStore(rdb),
		app.requireContact,
		func(userID int64) bool { return len(app.hub.GetAll(userID)) > 0 },
		app.sendToUser,
	)
	app.router = router
	return app, nil
}

const (
	websocketShutdownTimeout = 5 * time.Second
	httpShutdownTimeout      = 10 * time.Second
)

func (a *App) Run(ctx context.Context) error {
	if ctx == nil {
		ctx = context.Background()
	}
	listener, err := net.Listen("tcp", a.cfg.ListenAddr)
	if err != nil {
		return errors.Join(fmt.Errorf("listen on %s: %w", a.cfg.ListenAddr, err), a.closeResources())
	}
	server := &http.Server{
		Addr:              a.cfg.ListenAddr,
		Handler:           a.router,
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       90 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}
	return runHTTPServer(ctx, server, listener, a.hub, a.closeResources)
}

func runHTTPServer(ctx context.Context, server *http.Server, listener net.Listener, hub *Hub, cleanup func() error) error {
	serveResult := make(chan error, 1)
	go func() { serveResult <- server.Serve(listener) }()
	cleanupResources := func() error {
		if cleanup == nil {
			return nil
		}
		return cleanup()
	}
	select {
	case serveErr := <-serveResult:
		if errors.Is(serveErr, http.ErrServerClosed) {
			serveErr = nil
		}
		return errors.Join(serveErr, cleanupResources())
	case <-ctx.Done():
	}
	var shutdownErrors []error
	if hub != nil {
		sessionCtx, cancel := context.WithTimeout(context.Background(), websocketShutdownTimeout)
		if err := hub.Shutdown(sessionCtx); err != nil {
			shutdownErrors = append(shutdownErrors, fmt.Errorf("close websocket sessions: %w", err))
		}
		cancel()
	}
	httpCtx, cancel := context.WithTimeout(context.Background(), httpShutdownTimeout)
	if err := server.Shutdown(httpCtx); err != nil {
		shutdownErrors = append(shutdownErrors, fmt.Errorf("shutdown HTTP server: %w", err))
		_ = server.Close()
	}
	cancel()
	if err := cleanupResources(); err != nil {
		shutdownErrors = append(shutdownErrors, fmt.Errorf("close application resources: %w", err))
	}
	serveErr := <-serveResult
	if !errors.Is(serveErr, http.ErrServerClosed) && serveErr != nil {
		shutdownErrors = append(shutdownErrors, serveErr)
	}
	return errors.Join(shutdownErrors...)
}

func (a *App) closeResources() error {
	var closeErrors []error
	if a.redis != nil {
		if err := a.redis.Close(); err != nil {
			closeErrors = append(closeErrors, fmt.Errorf("close redis: %w", err))
		}
	}
	if a.db != nil {
		sqlDB, err := a.db.DB()
		if err != nil {
			closeErrors = append(closeErrors, fmt.Errorf("get postgres connection pool: %w", err))
		} else if err := sqlDB.Close(); err != nil {
			closeErrors = append(closeErrors, fmt.Errorf("close postgres: %w", err))
		}
	}
	return errors.Join(closeErrors...)
}

type readyCheck struct {
	name  string
	check func(context.Context) error
}

func (a *App) readyChecks() []readyCheck {
	return []readyCheck{
		{
			name: "postgres",
			check: func(ctx context.Context) error {
				sqlDB, err := a.db.DB()
				if err != nil {
					return err
				}
				return sqlDB.PingContext(ctx)
			},
		},
		{
			name: "redis",
			check: func(ctx context.Context) error {
				return a.redis.Ping(ctx).Err()
			},
		},
	}
}

func newReadyHandler(checks []readyCheck) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), time.Second)
		defer cancel()

		ok := true
		statuses := gin.H{}
		for _, item := range checks {
			if err := item.check(ctx); err != nil {
				ok = false
				statuses[item.name] = "unavailable"
				continue
			}
			statuses[item.name] = "ok"
		}

		if !ok {
			c.JSON(503, gin.H{"ok": false, "checks": statuses})
			return
		}
		c.JSON(200, gin.H{"ok": true, "checks": statuses})
	}
}

func configureGinMode(mode string) error {
	switch mode {
	case gin.DebugMode, gin.ReleaseMode, gin.TestMode:
		gin.SetMode(mode)
		return nil
	default:
		return fmt.Errorf("invalid GIN_MODE %q", mode)
	}
}

func (a *App) routes() (*gin.Engine, error) {
	r := gin.New()
	if err := r.SetTrustedProxies(a.cfg.TrustedProxies); err != nil {
		return nil, fmt.Errorf("set trusted proxies: %w", err)
	}
	r.Use(gin.Recovery())

	r.GET("/health", func(c *gin.Context) {
		c.JSON(200, gin.H{"ok": true})
	})
	r.GET("/ready", newReadyHandler(a.readyChecks()))

	api := r.Group("/api")
	{
		authGroup := api.Group("/auth")
		authGroup.POST("/login", a.secureLoginHandler)

		protected := api.Group("")
		protected.Use(a.secureAuthMiddleware())
		{
			protected.GET("/auth/session", func(c *gin.Context) {
				userID, ok := getUserID(c)
				if !ok {
					unauthorized(c)
					return
				}
				nickname, _ := c.Get("nickname")
				respondSuccess(c, gin.H{
					"userId":   userID,
					"nickname": nickname,
				})
			})
			protected.POST("/auth/keepalive", a.keepAliveHandler)
			protected.POST("/auth/logout", a.logoutHandler)
			protected.GET("/contacts", a.contactsHandler)
			protected.POST("/contacts/:targetId/notify-email", a.requireContactParam("targetId"), a.notifyEmailHandler)
			protected.GET("/availability", a.getAvailabilityHandler)
			protected.GET("/webrtc/status", a.webRTCStatusHandler)
			protected.GET("/webrtc/ice-config", a.iceConfigHandler)
			protected.PUT("/availability", a.updateAvailabilityHandler)
			protected.DELETE("/availability", a.clearAvailabilityHandler)
			protected.GET("/messages/:targetId", a.requireContactParam("targetId"), a.messagesHandler)
			protected.POST("/file/presign-upload", a.filePresignUploadHandler)
			protected.POST("/files/:fileId/complete", a.fileCompleteHandler)
			protected.POST("/files/:fileId/multipart/abort", a.fileMultipartAbortHandler)
			protected.GET("/files/:fileId/content", a.fileContentHandler)
			protected.GET("/files/:fileId/thumbnail", a.fileThumbnailHandler)

			// Compatibility window for migrated historical URLs only. New uploads use fileId.
			protected.GET("/file/download/:objectName", a.requireLegacyFileAccess(), a.downloadHandler)
		}
	}

	r.GET("/ws/chat", a.wsHandler)
	return r, nil
}

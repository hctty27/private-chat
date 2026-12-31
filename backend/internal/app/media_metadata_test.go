package app

import (
	"bytes"
	"context"
	"image"
	"image/jpeg"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"privatechat/internal/model"
)

type mediaStorage struct {
	*fakeFileStorage
	objects map[string][]byte
}

func (s *mediaStorage) Stat(_ context.Context, k string) (int64, error) {
	return int64(len(s.objects[k])), nil
}
func (s *mediaStorage) ReadPrefix(_ context.Context, k string, n int64) ([]byte, error) {
	p := s.objects[k]
	return p[:min(int64(len(p)), n)], nil
}
func jpegFixture(t *testing.T, w, h int) []byte {
	t.Helper()
	var b bytes.Buffer
	if e := jpeg.Encode(&b, image.NewRGBA(image.Rect(0, 0, w, h)), nil); e != nil {
		t.Fatal(e)
	}
	return b.Bytes()
}
func TestMediaMetadataVerifiedAndPrivate(t *testing.T) {
	original := jpegFixture(t, 1200, 1800)
	store := &mediaStorage{&fakeFileStorage{getURL: "https://r2.example/preview"}, map[string][]byte{"image": original, "image.thumb.jpg": jpegFixture(t, 427, 640), "image.preview.jpg": jpegFixture(t, 1067, 1600)}}
	manager := newFileManager(newFakeFileRepository(model.File{ID: 7, ObjectKey: "image", OwnerID: 1, ConversationID: "1_2", OriginalName: "image.jpg", ExpectedSize: int64(len(original)), Status: model.FileStatusPending}), store)
	w, h := 99, 99
	got, e := manager.Confirm(context.Background(), 1, 7, model.MediaDimensions{MediaWidth: &w, MediaHeight: &h})
	if e != nil || got.MediaWidth == nil || *got.MediaWidth != 1200 || *got.MediaHeight != 1800 || !*got.ThumbnailAvailable || !*got.PreviewAvailable {
		t.Fatalf("invalid confirmed metadata: %+v %v", got, e)
	}
	if _, e = manager.PresignPreview(context.Background(), 3, 7, time.Minute); e != errFileForbidden {
		t.Fatalf("foreign access: %v", e)
	}
	if _, e = manager.PresignPreview(context.Background(), 2, 7, time.Minute); e != nil || store.lastGetKey != "image.preview.jpg" {
		t.Fatalf("authorized preview: %v", e)
	}
}
func TestReadyFileRangeRedirect(t *testing.T) {
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeContent(w, r, "sample.mp4", time.Time{}, bytes.NewReader([]byte("0123456789")))
	}))
	defer origin.Close()
	contentType := "video/mp4"
	app := &App{files: newFileManager(newFakeFileRepository(model.File{ID: 8, OwnerID: 1, ConversationID: "1_2", ObjectKey: "video", OriginalName: "sample.mp4", Status: model.FileStatusReady, DetectedContentType: &contentType}), &fakeFileStorage{getURL: origin.URL})}
	g := gin.New()
	g.GET("/api/files/:fileId/content", func(c *gin.Context) { c.Set("userID", int64(2)); app.fileContentHandler(c) })
	web := httptest.NewServer(g)
	defer web.Close()
	req, _ := http.NewRequest("GET", web.URL+"/api/files/8/content", nil)
	req.Header.Set("Range", "bytes=3-5")
	resp, e := web.Client().Do(req)
	if e != nil {
		t.Fatal(e)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != 206 || string(b) != "345" || resp.Header.Get("Content-Range") != "bytes 3-5/10" {
		t.Fatalf("Range not preserved: %v %q", resp.StatusCode, b)
	}
}

func TestMediaMetadataPostgres(t *testing.T) {
	app := requirePostgresTestApp(t)
	user := model.User{ID: 2000000 + time.Now().UnixNano()%1000000, Username: "media-fixture-" + time.Now().Format("150405.000000000"), Nickname: "fixture", Password: "fixture"}
	if err := app.db.Create(&user).Error; err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { app.db.Delete(&user) })
	width, height, duration := 640, 480, int64(1200)
	file := model.File{ObjectKey: "fixture", OwnerID: user.ID, ConversationID: conversationID(user.ID, user.ID+1000000), OriginalName: "fixture.mp4", ExpectedSize: 10, ClaimedContentType: "video/mp4", Status: model.FileStatusPending}
	repo := gormFileRepository{db: app.db}
	if err := repo.Create(context.Background(), &file); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { app.db.Where("file_id = ?", file.ID).Delete(&model.Message{}); app.db.Delete(&file) })
	metadata := model.FileMediaMetadata{MediaDimensions: model.MediaDimensions{MediaWidth: &width, MediaHeight: &height, MediaDurationMs: &duration}, ThumbnailAvailable: boolPtr(true)}
	ready, err := repo.MarkReady(context.Background(), file.ID, 10, "video/mp4", time.Now(), metadata)
	if err != nil || ready.MediaWidth == nil || *ready.MediaWidth != width {
		t.Fatalf("persist metadata failed: %v", err)
	}
	id := "media-fixture-" + time.Now().Format("150405.000000000")
	dto, err := app.saveMessage(context.Background(), user.ID, user.ID+1000000, 4, nil, &ready, &id)
	if err != nil || dto.MediaWidth == nil || *dto.MediaWidth != width {
		t.Fatalf("dto: %+v %v", dto, err)
	}
	repeated, err := app.saveMessage(context.Background(), user.ID, user.ID+1000000, 4, nil, &ready, &id)
	if err != nil || repeated.ID != dto.ID || repeated.MediaDurationMs == nil || *repeated.MediaDurationMs != duration {
		t.Fatalf("idempotent retry: %+v %v", repeated, err)
	}
	var history model.Message
	if err := app.db.Preload("File").First(&history, dto.ID).Error; err != nil {
		t.Fatal(err)
	}
	if actual := toMessageDTO(history, time.UTC); actual.ThumbnailAvailable == nil || !*actual.ThumbnailAvailable {
		t.Fatalf("missing history metadata: %+v", actual)
	}
	if err := app.db.Model(&file).Update("media_width", 999999).Error; err == nil {
		t.Fatal("constraint accepted unbounded dimensions")
	}
}

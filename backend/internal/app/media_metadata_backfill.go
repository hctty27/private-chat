package app

import (
	"context"
	"fmt"

	"privatechat/internal/config"
	"privatechat/internal/model"
	platformdb "privatechat/internal/platform/db"
)

// BackfillMediaMetadata processes a single explicitly requested bounded page of
// legacy files. It never creates new objects, probes whole videos, or runs on startup.
func BackfillMediaMetadata(ctx context.Context, cfg config.Config, afterID int64, limit int) (nextID int64, scanned, updated int, err error) {
	if afterID < 0 || limit < 1 || limit > 100 {
		return afterID, 0, 0, fmt.Errorf("invalid page: limit 1..100 and nonnegative cursor")
	}
	db, e := platformdb.OpenPostgres(cfg)
	if e != nil {
		return afterID, 0, 0, e
	}
	sqlDB, e := db.DB()
	if e != nil {
		return afterID, 0, 0, e
	}
	defer sqlDB.Close()
	storage, e := platformdb.NewObjectStorageClient(cfg)
	if e != nil {
		return afterID, 0, 0, e
	}
	manager := newFileManager(gormFileRepository{db: db}, minioFileStorage{client: storage, bucket: cfg.StorageBucket, prefix: cfg.ObjectStoragePrefix})
	var rows []model.File
	e = db.WithContext(ctx).Where("status = ? AND id > ?", model.FileStatusReady, afterID).Order("id ASC").Limit(limit).Find(&rows).Error
	if e != nil {
		return afterID, 0, 0, e
	}
	nextID = afterID
	for _, file := range rows {
		if ctx.Err() != nil {
			return nextID, scanned, updated, ctx.Err()
		}
		nextID = file.ID
		scanned++
		if file.MediaWidth != nil && file.ThumbnailAvailable != nil && file.PreviewAvailable != nil {
			continue
		}
		if e = manager.ensureDetectedContentType(ctx, &file); e != nil {
			continue
		}
		metadata := manager.inspectMedia(ctx, file, *file.DetectedContentType, model.MediaDimensions{})
		// Do not turn unknown into false on a transient object-store failure.
		fields := map[string]any{}
		if file.MediaWidth == nil && metadata.MediaWidth != nil {
			fields["media_width"] = metadata.MediaWidth
			fields["media_height"] = metadata.MediaHeight
		}
		if file.ThumbnailAvailable == nil && metadata.ThumbnailAvailable != nil && *metadata.ThumbnailAvailable {
			fields["thumbnail_available"] = metadata.ThumbnailAvailable
		}
		if file.PreviewAvailable == nil && metadata.PreviewAvailable != nil && *metadata.PreviewAvailable {
			fields["preview_available"] = metadata.PreviewAvailable
		}
		if len(fields) == 0 {
			continue
		}
		result := db.WithContext(ctx).Model(&model.File{}).Where("id = ? AND status = ? AND media_width IS NOT DISTINCT FROM ? AND thumbnail_available IS NOT DISTINCT FROM ? AND preview_available IS NOT DISTINCT FROM ?", file.ID, model.FileStatusReady, file.MediaWidth, file.ThumbnailAvailable, file.PreviewAvailable).Updates(fields)
		if result.Error != nil {
			return nextID, scanned, updated, result.Error
		}
		if result.RowsAffected > 0 {
			updated++
		}
	}
	return nextID, scanned, updated, nil
}

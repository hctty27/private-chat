package app

import (
	"bytes"
	"context"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"strings"

	"privatechat/internal/model"
)

const mediaHeaderLimit = 256 << 10
const derivativeSizeLimit = 2 << 20

func previewObjectKey(key string) string { return key + ".preview.jpg" }
func validMediaDimensions(w, h int) bool {
	return w > 0 && h > 0 && w <= 16384 && h <= 16384 && int64(w)*int64(h) <= 100000000
}
func boolPtr(v bool) *bool { return &v }

func (m *fileManager) validDerivative(ctx context.Context, key string, maxEdge int) bool {
	n, err := m.storage.Stat(ctx, key)
	if err != nil || n <= 0 || n > derivativeSizeLimit {
		return false
	}
	p, err := m.storage.ReadPrefix(ctx, key, min(n, int64(mediaHeaderLimit)))
	if err != nil {
		return false
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(p))
	return err == nil && format == "jpeg" && validMediaDimensions(config.Width, config.Height) && config.Width <= maxEdge && config.Height <= maxEdge
}
func (m *fileManager) inspectMedia(ctx context.Context, file model.File, detected string, hint model.MediaDimensions) model.FileMediaMetadata {
	result := model.FileMediaMetadata{}
	imageMedia := isImageContentType(detected)
	videoMedia := strings.HasPrefix(detected, "video/") || (detected == "application/octet-stream" && strings.HasPrefix(file.ClaimedContentType, "video/"))
	audioMedia := strings.HasPrefix(detected, "audio/") || (detected == "application/octet-stream" && strings.HasPrefix(file.ClaimedContentType, "audio/"))
	if !imageMedia && !videoMedia && !audioMedia {
		return result
	}
	if (videoMedia || imageMedia) && hint.MediaWidth != nil && hint.MediaHeight != nil && validMediaDimensions(*hint.MediaWidth, *hint.MediaHeight) {
		result.MediaWidth = hint.MediaWidth
		result.MediaHeight = hint.MediaHeight
	}
	if imageMedia {
		if prefix, err := m.storage.ReadPrefix(ctx, file.ObjectKey, min(file.ExpectedSize, int64(mediaHeaderLimit))); err == nil {
			if config, _, err := image.DecodeConfig(bytes.NewReader(prefix)); err == nil && validMediaDimensions(config.Width, config.Height) {
				w, h := config.Width, config.Height
				if result.MediaWidth == nil || !((*result.MediaWidth == w && *result.MediaHeight == h) || (*result.MediaWidth == h && *result.MediaHeight == w)) {
					result.MediaWidth = &w
					result.MediaHeight = &h
				}
			}
		}
	}
	if (videoMedia || audioMedia) && hint.MediaDurationMs != nil && *hint.MediaDurationMs > 0 && *hint.MediaDurationMs <= 86400000 {
		result.MediaDurationMs = hint.MediaDurationMs
	}
	if imageMedia || videoMedia {
		result.ThumbnailAvailable = boolPtr(m.validDerivative(ctx, thumbnailObjectKey(file.ObjectKey), 640))
	}
	if imageMedia {
		result.PreviewAvailable = boolPtr(m.validDerivative(ctx, previewObjectKey(file.ObjectKey), 1600))
	}
	return result
}

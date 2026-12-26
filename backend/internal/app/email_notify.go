package app

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"log"
	"math/rand/v2"
	"net/http"
	"net/mail"
	"strconv"
	"strings"
	"time"

	"privatechat/internal/model"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

const (
	emailNotifyCooldown          = 60
	emailNotifyDailySendLimit    = 50
	emailNotifyDailyReceiveLimit = 30
)

// Atomically enforce recipient-wide cooldown and daily attempt limits across instances.
// Selection excludes the previous template, including for shared recipient addresses.
var reserveEmailNotification = redis.NewScript(`
if redis.call('EXISTS', KEYS[1]) == 1 then return -1 end
if tonumber(redis.call('GET', KEYS[2]) or '0') >= tonumber(ARGV[3]) then return -2 end
if tonumber(redis.call('GET', KEYS[3]) or '0') >= tonumber(ARGV[4]) then return -3 end
local n = tonumber(ARGV[5])
local last = tonumber(redis.call('GET', KEYS[4]) or '-1')
local chosen = tonumber(ARGV[6])
if last >= 0 and last < n then
  chosen = tonumber(ARGV[7])
  if chosen >= last then chosen = chosen + 1 end
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
for i = 2, 3 do
  redis.call('INCR', KEYS[i])
  redis.call('EXPIRE', KEYS[i], 172800)
end
redis.call('SET', KEYS[4], chosen)
return chosen
`)

var releaseEmailNotification = redis.NewScript(`
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`)

func notificationAddress(email *string) string {
	if email == nil {
		return ""
	}
	raw := strings.TrimSpace(*email)
	parsed, err := mail.ParseAddress(raw)
	if err != nil || parsed.Address != raw || len(raw) > 254 {
		return ""
	}
	return parsed.Address
}

func (a *App) emailNotifyAvailable(email *string) bool {
	return strings.TrimSpace(a.cfg.ResendAPIKey) != "" &&
		strings.TrimSpace(a.cfg.ResendFrom) != "" &&
		notificationAddress(email) != ""
}

func notificationRedisKeys(userID int64, address string, now time.Time) []string {
	hash := sha256.Sum256([]byte(strings.ToLower(address)))
	recipient := fmt.Sprintf("%x", hash[:])
	day := now.UTC().Format("20060102")
	return []string{
		"email_notify:cooldown:" + recipient,
		fmt.Sprintf("email_notify:sent:%d:%s", userID, day),
		"email_notify:received:" + recipient + ":" + day,
		"email_notify:last:" + recipient,
	}
}

func (a *App) notifyEmailHandler(c *gin.Context) {
	userID, ok := getUserID(c)
	if !ok {
		unauthorized(c)
		return
	}
	targetID, err := strconv.ParseInt(c.Param("targetId"), 10, 64)
	if err != nil || targetID <= 0 || targetID == userID {
		respondError(c, http.StatusBadRequest, http.StatusBadRequest, "目标用户无效")
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 12*time.Second)
	defer cancel()
	// The route also verifies the sender's contact relationship. Require reciprocity
	// before allowing an outbound notification to an opted-in recipient.
	if err := a.requireContact(ctx, targetID, userID); err != nil {
		if errors.Is(err, errContactForbidden) {
			forbidden(c, "无权发送邮件通知")
		} else {
			respondError(c, http.StatusInternalServerError, http.StatusInternalServerError, "联系人关系校验失败")
		}
		return
	}
	var target model.User
	if err := a.db.WithContext(ctx).Select("id", "email").First(&target, targetID).Error; err != nil {
		respondError(c, http.StatusBadRequest, http.StatusBadRequest, "邮件通知不可用")
		return
	}
	if !a.emailNotifyAvailable(target.Email) || a.redis == nil {
		respondError(c, http.StatusServiceUnavailable, http.StatusServiceUnavailable, "邮件通知不可用")
		return
	}
	address := notificationAddress(target.Email)
	keys := notificationRedisKeys(userID, address, time.Now())
	token := uuid.NewString()
	n := len(notificationTemplates)
	index, err := reserveEmailNotification.Run(ctx, a.redis, keys, token, emailNotifyCooldown,
		emailNotifyDailySendLimit, emailNotifyDailyReceiveLimit, n, rand.IntN(n), rand.IntN(n-1)).Int()
	if err != nil {
		respondError(c, http.StatusServiceUnavailable, http.StatusServiceUnavailable, "邮件通知暂时不可用")
		return
	}
	if index < 0 {
		message := "发送过于频繁，请稍后再试"
		if index == -2 || index == -3 {
			message = "已达到每日邮件通知上限"
		}
		respondError(c, http.StatusTooManyRequests, http.StatusTooManyRequests, message)
		return
	}
	if index >= n {
		respondError(c, http.StatusServiceUnavailable, http.StatusServiceUnavailable, "邮件通知暂时不可用")
		return
	}

	err = sendNotificationEmail(ctx, emailNotifyHTTPClient, resendEmailEndpoint,
		a.cfg.ResendAPIKey, a.cfg.ResendFrom, address, token, buildNotificationEmail(index))
	if err != nil {
		// Only release a definitely rejected request. A timeout might have been
		// accepted upstream; retain cooldown in that case. Daily limits count attempts.
		var rejected emailRejected
		if errors.As(err, &rejected) {
			releaseCtx, releaseCancel := context.WithTimeout(context.Background(), time.Second)
			defer releaseCancel()
			_ = releaseEmailNotification.Run(releaseCtx, a.redis, keys[:1], token).Err()
		}
		// Do not log the recipient, API key, content or provider response body.
		log.Printf("email notification failed for sender %d, target %d", userID, targetID)
		respondError(c, http.StatusBadGateway, http.StatusBadGateway, "邮件通知未确认发送，请稍后重试")
		return
	}
	respondSuccess(c, gin.H{"accepted": true, "cooldownSeconds": emailNotifyCooldown})
}

package app

import (
	"fmt"
	"html"
)

type emailTemplate struct {
	subject, tip, background, accent, layout string
}

// Original, low-sensitivity content; no brand impersonation, tracking or links.
var notificationTemplates = []emailTemplate{
	{"数字生活 · 今日更新", "定期整理常用文件，让桌面保持清爽。", "#f5f5f7", "#252525", "minimal"},
	{"效率笔记 · 新一期", "把需要专注的任务安排在精力充沛的时段。", "#eef4ff", "#1754a5", "banner"},
	{"生活灵感 · 片刻休息", "忙碌时记得起身走一走，给自己一点休息时间。", "#eff5eb", "#496c49", "minimal"},
	{"探索指南 · 周末灵感", "安排一次短途散步，发现熟悉街道的新风景。", "#faf0e0", "#936326", "editorial"},
	{"阅读时光 · 今日一页", "每天留出几分钟阅读自己感兴趣的内容。", "#f8f0ef", "#944f55", "editorial"},
	{"科技简报 · 小技巧", "及时更新常用软件，保持设备安全。", "#edf3f8", "#426581", "banner"},
	{"日常清单 · 简化一点", "整理今天的待办事项，先完成最重要的一项。", "#f4f1fa", "#675391", "minimal"},
	{"创意札记 · 新灵感", "把突然想到的点子记录下来，留待以后探索。", "#fff4e5", "#995c27", "editorial"},
	{"绿色生活 · 日常建议", "出门时带上可重复使用的水杯。", "#e9f5ef", "#2e7351", "banner"},
	{"专注时刻 · 今日提示", "为重要工作预留一段不被打扰的时间。", "#f0f1f3", "#353c48", "minimal"},
	{"周末手记 · 轻松一刻", "提前规划休息时间，给自己留出一点自由空间。", "#f8ece7", "#935646", "editorial"},
	{"摄影随笔 · 观察光线", "试着在不同的时间观察同一个地方的光线变化。", "#e9edf9", "#4e5c9d", "banner"},
}

func buildNotificationEmail(index int) notificationEmail {
	t := notificationTemplates[index]
	subject, tip := html.EscapeString(t.subject), html.EscapeString(t.tip)
	footer := "这是您已启用的邮件提醒。若不再需要，请联系服务管理员关闭。"
	var body string
	switch t.layout {
	case "banner":
		body = fmt.Sprintf("<div style='background:%s;color:#fff;padding:28px;font-size:22px;font-weight:bold'>%s</div><div style='padding:28px;font-size:16px;line-height:1.7'>%s</div>", t.accent, subject, tip)
	case "editorial":
		body = fmt.Sprintf("<div style='padding:30px;border-top:5px solid %s'><h1 style='font-family:Georgia,serif;font-size:24px;color:%s'>%s</h1><hr style='border:0;border-top:1px solid #ddd'><p style='font-size:16px;line-height:1.8'>%s</p></div>", t.accent, t.accent, subject, tip)
	default:
		body = fmt.Sprintf("<div style='padding:36px;text-align:center'><h1 style='font-size:25px;color:%s'>%s</h1><p style='font-size:16px;line-height:1.8'>%s</p></div>", t.accent, subject, tip)
	}
	return notificationEmail{
		Subject: t.subject,
		Text:    t.subject + "\n\n" + t.tip + "\n\n" + footer,
		HTML:    fmt.Sprintf("<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'></head><body style='margin:0;background:%s;font-family:Arial,sans-serif;color:#252525'><div style='max-width:600px;margin:24px auto;background:#fff;border-radius:12px;overflow:hidden'>%s<p style='font-size:12px;color:#666;padding:0 24px 24px;line-height:1.6'>%s</p></div></body></html>", t.background, body, footer),
	}
}

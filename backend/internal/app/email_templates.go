package app

import (
	"fmt"
	"html"
	"strings"
)

type emailTemplate struct {
	section, subject, intro, first, second, background, accent, layout string
}

// Original editorial content, with an accurate opt-in reminder notice.
// No third-party branding, external images, tracking pixels, or deceptive offers.
var notificationTemplates = []emailTemplate{
	{"数字生活", "整理手机相册的三个小步骤", "照片越积越多时，不必一次整理完。从最容易处理的内容开始就好。", "先删除重复截图和模糊照片，再按旅行、工作或日常建立相册。", "整理完成后检查备份是否成功，再决定是否删除本地副本。", "#f4f5f7", "#283548", "minimal"},
	{"效率笔记", "把一天安排得更从容", "有时候，减少任务比增加工具更有帮助。今天可以试试以下两种做法。", "在开始工作前写下三件最重要的事，把最费脑力的一件放在前面。", "每次专注工作结束后留出几分钟，记录进度并安排下一步。", "#edf4ff", "#214f88", "banner"},
	{"生活灵感", "给忙碌的一天留一点空白", "不必把每一个空闲时段都安排得满满当当。适当休息也能帮助保持注意力。", "午休时离开屏幕，找一个安静的地方走几分钟。", "晚上准备好第二天常用的物品，减少早晨临时寻找的时间。", "#eef5ed", "#416347", "editorial"},
	{"探索指南", "周末散步可以从身边开始", "探索不一定意味着远行。重新认识熟悉的街区，也是一种轻松的休息方式。", "选一条平时较少经过的步行路线，出门前确认天气。", "带好饮水，留意公园、建筑和沿途的季节变化。", "#f8f1e5", "#795321", "editorial"},
	{"阅读时光", "让阅读成为更轻松的习惯", "阅读计划不必复杂，比起追求数量，持续读到自己感兴趣的内容更重要。", "把正在读的书放在容易拿到的地方，每天留出十分钟。", "读完一段后，用自己的话记下一条值得回看的想法。", "#f8efef", "#88494f", "minimal"},
	{"科技简报", "定期检查数字设备的安全设置", "一些简单的维护可以减少常见的账户和设备风险。", "检查系统和浏览器更新，为重要账户开启双重验证。", "清理不再使用的应用权限，确认重要文件已有独立备份。", "#edf3f8", "#385c77", "banner"},
	{"日常清单", "用一张清单减少临时决定", "把重复事项集中记录下来，可以降低忙碌时遗漏步骤的概率。", "将需要购买的物品按类别整理，出门前检查一遍。", "每天结束前归档已完成的事项，将剩余任务移到合适的日期。", "#f3f0f8", "#5b477e", "minimal"},
	{"创意札记", "给新想法一个收集的地方", "灵感经常出现在意料之外的时间。简单记录比追求完整方案更实用。", "用随手可打开的笔记记录关键词、疑问或观察。", "每周回顾一次笔记，挑出一个可以尝试的小项目。", "#fff4e7", "#8b5021", "editorial"},
	{"绿色生活", "从容易坚持的小习惯开始", "日常生活中的环保选择不必追求一步到位，先从自己能持续做到的事情开始。", "出门时携带可重复使用的水杯或购物袋。", "购买新物品前检查家中是否已有可替代的用品。", "#eaf5ef", "#316b4d", "banner"},
	{"专注时刻", "如何减少工作中的切换成本", "频繁在不同任务之间切换容易打断思路，给同类事项安排固定时段会更轻松。", "将非紧急消息集中到几个合适的时间查看。", "结束一个任务前写下当前进度，方便下一次继续。", "#f0f2f5", "#343e4d", "minimal"},
	{"周末手记", "为下一周做一点准备", "利用短时间整理环境和日程，可以让周一开始得更从容。", "查看未来几天的安排，提前准备需要携带的物品。", "留出一段不被任务占用的休息时间，保持计划的弹性。", "#f8eee8", "#824f3d", "editorial"},
	{"摄影随笔", "同一个地方，不同的光线", "拍摄日常景物时，观察光线的方向和变化往往比更换设备更有价值。", "试着在上午和傍晚观察同一处景物，比较阴影和色彩。", "拍摄时先调整站位与构图，再决定是否需要后期处理。", "#edf0fa", "#43568b", "banner"},
}

func buildNotificationEmail(index int) notificationEmail {
	t := notificationTemplates[index]
	section, subject, intro := html.EscapeString(t.section), html.EscapeString(t.subject), html.EscapeString(t.intro)
	first, second := html.EscapeString(t.first), html.EscapeString(t.second)
	footer := "您已启用此邮件提醒。如需停止接收，可联系服务管理员关闭。"
	var heading string
	switch t.layout {
	case "banner":
		heading = fmt.Sprintf("<div style='background:%s;color:#fff;padding:24px 26px'><div style='font-size:13px;letter-spacing:1px'>%s</div><h1 style='font-size:24px;line-height:1.4;margin:12px 0 0'>%s</h1></div>", t.accent, section, subject)
	case "editorial":
		heading = fmt.Sprintf("<div style='padding:26px 26px 12px;border-top:4px solid %s'><div style='font-size:13px;color:%s'>%s</div><h1 style='font-family:Georgia,serif;font-size:25px;line-height:1.45;margin:14px 0 0'>%s</h1></div>", t.accent, t.accent, section, subject)
	default:
		heading = fmt.Sprintf("<div style='padding:30px 26px 12px;text-align:center'><div style='font-size:13px;letter-spacing:1px;color:%s'>%s</div><h1 style='font-size:25px;line-height:1.4;margin:14px 0 0'>%s</h1></div>", t.accent, section, subject)
	}
	body := fmt.Sprintf("<div style='padding:16px 26px 28px;font-size:15px;line-height:1.8'><p style='margin:0 0 22px'>%s</p><div style='border-top:1px solid #dedede;padding-top:16px'><div style='font-size:12px;font-weight:bold;color:%s'>01 / 实用建议</div><p style='margin:6px 0 18px'>%s</p><div style='font-size:12px;font-weight:bold;color:%s'>02 / 延伸思考</div><p style='margin:6px 0 0'>%s</p></div></div>", intro, t.accent, first, t.accent, second)
	return notificationEmail{
		Subject: t.subject,
		Text:    strings.Join([]string{t.section, t.subject, t.intro, "01 / 实用建议\n" + t.first, "02 / 延伸思考\n" + t.second, footer}, "\n\n"),
		HTML:    fmt.Sprintf("<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'></head><body style='margin:0;background:%s;color:#242424;font-family:Arial,sans-serif'><table role='presentation' width='100%%' cellpadding='0' cellspacing='0'><tr><td align='center' style='padding:20px 12px'><table role='presentation' width='100%%' cellpadding='0' cellspacing='0' style='max-width:600px;background:#fff;border-collapse:separate;border-radius:10px;overflow:hidden'><tr><td>%s%s</td></tr><tr><td style='border-top:1px solid #e6e6e6;padding:16px 26px;color:#626262;font-size:12px;line-height:1.7'>%s</td></tr></table></td></tr></table></body></html>", t.background, heading, body, footer),
	}
}

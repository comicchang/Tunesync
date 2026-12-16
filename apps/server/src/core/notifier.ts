import type { MissingTrackWebhookPayload, NotificationSettings } from '@tunesync/shared';
import { assertSafeOutboundUrl } from './ssrf-guard.js';

export interface NotificationMessage {
  event: 'sync_finished' | 'sync_error' | 'auth_expired' | 'missing_tracks' | 'test';
  title: string;
  body: string;
}

export async function dispatchNotification(
  settings: NotificationSettings,
  msg: NotificationMessage,
  options: { force?: boolean } = {},
): Promise<{ ok: boolean; message: string }> {
  if (!options.force && !settings.enabled) {
    return { ok: true, message: '通知未启用' };
  }

  const fullText = `${msg.title}\n${msg.body}`;

  try {
    if (settings.provider === 'telegram') {
      const token = settings.telegramBotToken?.trim();
      const chatId = settings.telegramChatId?.trim();
      if (!token || !chatId) {
        return { ok: false, message: '请先填写 Telegram Bot Token 和 Chat ID' };
      }
      const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: fullText,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return { ok: false, message: `Telegram 返回 HTTP ${res.status}: ${errText.slice(0, 160)}` };
      }
      return { ok: true, message: 'Telegram 通知发送成功' };
    }

    if (settings.provider === 'bark') {
      const baseUrl = settings.barkUrl?.trim().replace(/\/+$/, '');
      if (!baseUrl) {
        return { ok: false, message: '请先填写 Bark 推送地址（例如 https://api.day.app/YOUR_KEY）' };
      }
      await assertSafeOutboundUrl(baseUrl, { allowHttp: true, allowPrivateLan: true });
      const res = await fetch(baseUrl, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          title: msg.title,
          body: msg.body,
          group: 'Tunesync',
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return { ok: false, message: `Bark 返回 HTTP ${res.status}: ${errText.slice(0, 160)}` };
      }
      return { ok: true, message: 'Bark 通知发送成功' };
    }

    // Generic Webhook (auto-compatible with Feishu, DingTalk, Discord, Slack, and custom receivers)
    const webhookUrl = settings.webhookUrl?.trim();
    if (!webhookUrl) {
      return { ok: false, message: '请先填写 Webhook URL' };
    }

    let payload: Record<string, unknown>;
    if (/feishu\.cn|larksuite\.com/i.test(webhookUrl)) {
      payload = {
        msg_type: 'text',
        content: { text: fullText },
      };
    } else if (/oapi\.dingtalk\.com/i.test(webhookUrl)) {
      payload = {
        msgtype: 'text',
        text: { content: fullText },
      };
    } else if (/discord\.com\/api\/webhooks/i.test(webhookUrl)) {
      payload = {
        content: `**${msg.title}**\n${msg.body}`,
      };
    } else {
      payload = {
        source: 'Tunesync',
        event: msg.event,
        title: msg.title,
        text: fullText,
        message: msg.body,
        timestamp: Date.now(),
      };
    }

    await assertSafeOutboundUrl(webhookUrl, { allowHttp: true, allowPrivateLan: true });
    const res = await fetch(webhookUrl, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { ok: false, message: `Webhook 返回 HTTP ${res.status}: ${errText.slice(0, 160)}` };
    }
    return { ok: true, message: 'Webhook 通知发送成功' };
  } catch (err) {
    return {
      ok: false,
      message: `通知发送失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function dispatchMissingTracksWebhook(
  settings: NotificationSettings,
  payload: MissingTrackWebhookPayload,
): Promise<{ ok: boolean; message: string }> {
  const missingWebhookUrl = settings.missingTrackWebhookUrl?.trim() || '';
  const shouldNotifyChannel = Boolean(settings.enabled && settings.onMissingTracks);

  if (!missingWebhookUrl && !shouldNotifyChannel) {
    return { ok: true, message: '缺曲推送未启用' };
  }

  let allOk = true;
  const messages: string[] = [];

  if (missingWebhookUrl) {
    try {
      await assertSafeOutboundUrl(missingWebhookUrl, { allowHttp: true, allowPrivateLan: true });
      const res = await fetch(missingWebhookUrl, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        allOk = false;
        const errText = await res.text().catch(() => '');
        messages.push(
          `缺曲自动化 Webhook 返回 HTTP ${res.status}: ${errText.slice(0, 160)}`,
        );
      } else {
        messages.push('缺曲自动化 Webhook 发送成功');
      }
    } catch (err) {
      allOk = false;
      messages.push(
        `缺曲自动化 Webhook 发送失败：${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  const sameAsPrimaryWebhook =
    Boolean(missingWebhookUrl) &&
    settings.provider === 'webhook' &&
    settings.webhookUrl?.trim() === missingWebhookUrl;

  if (shouldNotifyChannel && !sameAsPrimaryWebhook) {
    const previewLines = payload.tracks.slice(0, 8).map((t) => {
      const artistText = t.artists.length > 0 ? ` - ${t.artists.join(' / ')}` : '';
      return `• ${t.title}${artistText}`;
    });
    if (payload.tracks.length > 8) {
      previewLines.push(`...等共 ${payload.missingCount} 首`);
    }
    const targetLabel = payload.rule.targetPlaylistName || payload.rule.targetPlaylistId;
    const body = [
      `目标：${payload.rule.targetPlatform} / ${targetLabel}`,
      ...previewLines,
    ].join('\n');

    const res = await dispatchNotification(settings, {
      event: 'missing_tracks',
      title: `Tunesync 发现 ${payload.missingCount} 首缺失曲目 · ${payload.rule.name}`,
      body,
    });
    if (!res.ok) allOk = false;
    messages.push(res.message);
  }

  return {
    ok: allOk,
    message: messages.join('；') || '缺曲推送已处理',
  };
}

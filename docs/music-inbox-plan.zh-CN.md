# Tunesync 音乐收件箱｜从一次导入到随手收歌

产品与开发提案 · 2026-12-13 · 基于 `7b2c64f`（9 入口精简架构）

**让用户在收到音乐分享的那一刻，只做一个决定：先收下。** 等有空听了，再决定留哪几首、存到哪个平台。第一次打开不需要选择来源格式、目标账号或版本策略。

例如，通勤时朋友发来一首网易云单曲，中午又看到一份 QQ 音乐或 Spotify 歌单。用户分两次贴进收件箱就能离开。晚上打开电脑，从两份分享中挑出三首，一次加入 Apple Music 的「喜爱的歌曲」或「夜跑」。剩下的歌仍在原处，明天接着听。

## 1. 入口如何融入 9 入口结构（零重复）

**不新增侧栏一级项，也不拆散现有的「导入导出」。** 外部音乐进来的入口全站只保留 1 个，通过「先收下」和「立即导入」分流：

| 用户要做的事 | 位置 | 体验说明 |
| --- | --- | --- |
| 任意页面随手收歌 | 顶栏全局 `+ 收歌` 快捷弹窗 | 在总览、曲库、每日发现等任意页面贴链接或文本，点一次「收下」即可继续当前浏览 |
| 收歌、挑歌与批量导入 | `导入导出` → Tab 1「收歌与导入」（默认页） | 顶部一个统一输入区（链接 / 文本，可切文件 / Discogs），提供「先收下」与「立即导入」两种去向；下方直接展示持久化收件箱列表 |
| 扫描本地目录 | `导入导出` → Tab 2「本地目录」 | 保持原位，不拆去「我的曲库」，支持导入或转入收件箱 |
| 导出歌单 | `导入导出` → Tab 3「导出歌单」 | 保持原位，不拆去「我的曲库」，不制造重复导出入口 |

新增 `/inbox` 路由别名直达 `导入导出` Tab 1（默认定位收件箱）；旧书签 `/transfer` 与 `?tab=transfer` 保持完全兼容。侧栏「导入导出」可展示待听分享份数（按卡片数计，一张 300 首歌单只占 1 条，不显示红色告警）。

## 2. 用户实际看到什么

```text
导入导出                                                    [ + 收歌 ]（顶栏全局）
[ 收歌与导入 3 ]  [ 本地目录 ]  [ 导出歌单 ]

┌──────────────────────────────────────────────────────────────────────┐
│ 粘贴单曲、歌单、B站/YouTube 视频链接，或每行一首「歌名 - 歌手」         │
│ 切换其他来源：上传文件 / Discogs             [ 立即导入 ]  [ 先收下 ]  │
└──────────────────────────────────────────────────────────────────────┘

待听 3      需补充 1      已处理                       搜索收件箱

今天
  ▶  晴天 · 周杰伦              网易云   已收进 [QQ]        [加入歌单]
  ▸  深夜开车                   QQ 音乐  32 首              [展开挑歌]
     已选 4 首 · 上次看到第 12 首

昨天
  ▸  演唱会合集                 YouTube  8 首               [展开挑歌]

已选 5 首，来自 2 份分享                       [加入歌单]   [归档]
```

### 三个关键交互

1. **先收下。** 写入本机 SQLite 后立刻返回「已收下 · 识别中」，支持撤销，无需等远端解析。没有绑定任何目标账号也能收；需要来源账号才能读取的链接提示「连接来源账号后重试」。不自动读取剪贴板。
2. **回来听。** 单曲直接展示歌名、歌手、来源与**本地曲库已有标记**（零网络开销，复用重叠平台 Logo 栈）。整张歌单折叠成一张卡片，展开后支持勾选、进度记忆、原平台链接与 **30 秒试听**（优先用源平台试听链，缺失时按需走 `/api/library/preview` 懒查 Deezer / iTunes 兜底）。跨卡片勾选持久化，刷新页面或换设备继续上次选择。
3. **决定去处。** 点「加入歌单」才选目标：**置顶展示各平台「我喜欢 / 喜爱的歌曲」和最近使用歌单**，支持追加到已有可写歌单或直接在弹窗内 `+ 新建歌单`。默认勾选「加入后移出待听」（取消勾选可连续加入第二个平台）。归档可恢复，删除收件箱记录绝不改动远端平台歌单。

### 边界与例外

- **一条分享一张卡。** 一次粘贴多条链接（上限 10 条）自动拆分批量收取并逐条回报结果；纯文本清单作为一份。重复单曲定位已有卡片并允许「重新放回待听」；重复歌单可选「查看已收版本」或「重新收一份」，不覆盖既有选曲进度。
- **解析不到也能留下。** 保留原链接，进入「需补充」，支持手动补录歌名/歌手或更换链接重试。
- **部分成功能继续。** 选 10 首中 8 首成功或已存在、2 首待确认或未找到：前 8 首标记已处理，后 2 首留在待听继续处理。未找到的曲目后续在[缺曲心愿单](daily-mix-and-wishlist-plan.zh-CN.md)上线后可一键订阅追踪。
- **收下只影响收件箱。** 不自动写入「我喜欢」、不建同步规则、不把暂存记录计入每日发现偏好。

## 3. 技术复用与数据模型

复用现有 [playlist-formats.ts](../apps/server/src/core/playlist-formats.ts)、[share-link-parser.ts](../apps/server/src/core/share-link-parser.ts) 与 [playlist-transfer.ts](../apps/server/src/core/playlist-transfer.ts)，并顺手补齐 `share-link-parser.ts` 按当前用户 `userId` 过滤账号的家庭空间隔离。

| 环节 | 实现方案 |
| --- | --- |
| 四平台单曲解析 | 首版直接覆盖 **网易云**（抽取已有 `/weapi/v3/song/detail`）、**QQ 音乐**（复用 `get_song_detail_yqq`）、**Apple Music**（已有 `/catalog/{storefront}/songs` + 无账号 iTunes Lookup API 兜底）、**Spotify**（`GET /v1/tracks/{id}` + 无账号 oEmbed 兜底）。字段不足时降级到「需补充」由用户手动补齐 |
| 歌单与视频链接 | 复用已有公开分享歌单解析及 B站 / YouTube 分 P 与章节解析 |
| 曲库已有标记 | 读取列表时用本地 `library_tracks` 索引按规范化 `title + artist` 或 `isrc` 轻量比对，附带 `savedPlatforms` |
| 匹配与写入核对 | 复用 `PlaylistTransferService` 并支持 500 首上限分批提示与批内索引到稳定行 ID 映射。采用**分级核对策略**：接口明确 2xx 直接标记完成；仅在超时 / 5xx / 重启导致的 `VERIFYING` 状态时回读目标歌单核对（兼容 Apple Music `catalogId` 比对），避免大歌单每次入单触发 429 |

### 存储表与接口

在 [schema.ts](../apps/server/src/db/schema.ts) 与 [db/index.ts](../apps/server/src/db/index.ts) 新增两张表：

| 表 | 关键字段 |
| --- | --- |
| `inbox_items` | `id`, `user_id`, `source_type` (`single` / `playlist` / `video` / `text` / `manual`), `source_platform`, `canonical_key`, `raw_input`, `source_url`, `title`, `cover_url`, `parse_status` (`PARSING` / `READY` / `NEEDS_INFO`), `parse_error`, `last_viewed_index`, `lease_expires_at`, `created_at`, `updated_at` |
| `inbox_tracks` | `id`（稳定行 ID）, `item_id`, `user_id`, `source_index`, `track_json`, `selected`, `status` (`PENDING` / `COMMITTING` / `VERIFYING` / `ADDED` / `ALREADY_EXISTS` / `ARCHIVED`), `last_error`, `committed_account_id`, `committed_playlist_id`, `committed_playlist_name`, `committed_track_id`, `committed_at`, `updated_at` |

新增接口（全部按当前登录用户隔离）：
- `POST /api/inbox`：收取链接、分享文案或文本清单（先落库再异步解析，支持单次最多 10 条链接）
- `GET /api/inbox`：分页查询待听 / 需补充 / 已处理列表，附带统计数与 `savedPlatforms`
- `GET /api/inbox/:id` / `PATCH /api/inbox/:id` / `DELETE /api/inbox/:id`：查看详情、手动补录/更新浏览进度/归档恢复、删除卡片（不改动远端歌单；写入中拒绝删除）
- `POST /api/inbox/:id/retry`：重新解析失败或需补充的条目
- `PATCH /api/inbox/tracks`：保存跨卡片勾选或批量归档/恢复待听
- `POST /api/inbox/match`、`POST /api/inbox/commit`：包装现有匹配与提交服务，记录稳定行 ID 处理结果

## 4. 交付阶段与验收

| 阶段 | 内容 | 验收标志 |
| --- | --- | --- |
| **1A · 后端与解析** | 建表、四平台单曲链接解析、异步收取与重启恢复、`share-link-parser` 用户隔离、全部 `/api/inbox/*` 路由 | 无目标账号可收歌；网易云/QQ/Spotify/Apple Music 单曲、歌单、文本均可解析落库；重启后恢复未完成解析 |
| **1B · 统一交互与全局入口** | `导入导出` Tab 1 升级为「收歌与导入」、顶栏全局 `+ 收歌` 弹窗、跨卡片选曲、30 秒试听、曲库已有标记、置顶「我喜欢」与新建歌单 | 同一入口支持「先收下」与「立即导入」，零重复入口；移动端与中英文完整 |
| **1C · 回归测试** | 新增 `music-inbox.test.ts`，回归 `transfer.test.ts` 与 `i18n-locales.test.ts` | `pnpm typecheck`、`pnpm build`、`pnpm test` 全部通过 |

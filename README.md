# WPY Boom

天津大学「青年湖底」（微北洋社区）全板块只读浏览与本地 SQLite 收藏自托管 Web 客户端。

架构与交互风格参考 [ppxb/jm-boom](https://github.com/ppxb/jm-boom)，前后端打包为单一 Docker 容器（Rust Axum + SQLite + React + Tailwind CSS）。

## 核心特性

- **全部板块只读浏览**：覆盖青年湖底全部分区（全部、精华、后端下发的全部 `posttypes` 分区、校务专区各部门子筛选、北洋热搜/热门标签、全站关键词与 `#MP` 帖子号直达）。
- **桌面端交互优化**：支持 `⌘/Ctrl + 点击` 或鼠标中键新开标签页进入帖子；板块、排序、搜索与页码同步至 URL，返回时自动恢复精确滚动位置。
- **彻底只读防误操作**：后端与前端均不暴露发帖、评论、回复、点赞、点踩、删帖、官方收藏等写接口。
- **纯本地 SQLite 收藏与离线快照**：收藏记录与帖子完整 JSON 快照持久化在容器的 `/app/data/app.db`，后台自动缓存帖子原图，原帖被删后仍可离线阅读；支持只读一键导入湖底账号原有官方收藏。
- **本地阅读历史**：自动记录浏览足迹，支持多选批量清除与清空。
- **账号托管与每日自动签到**：在「设置 → 账号与签到」加密保存微北洋学号密码，后端自动登录并续期令牌，支持每日自动浏览打卡（触发每日首次浏览帖子 `+3` 经验）与手动立即签到。

## Docker 快速部署

### 方式一：直接拉取 GitHub 自动构建镜像（推荐）

公开镜像：`ghcr.io/frun1na/wpy-boom:latest`

```bash
docker run -d \
  --name vby-lake \
  --restart unless-stopped \
  --security-opt no-new-privileges:true \
  -p 127.0.0.1:3001:3000 \
  -v vby-lake-data:/app/data \
  ghcr.io/frun1na/wpy-boom:latest
```

升级更新只需：

```bash
docker compose pull && docker compose up -d
```

### 方式二：本地源码构建

```bash
docker compose up -d --build
curl -fsS http://127.0.0.1:3001/health
```

默认仅绑定宿主机回环地址 `127.0.0.1:3001`（不直接暴露公网）。

### 本地通过 SSH 隧道访问

```bash
ssh -N -L 3001:127.0.0.1:3001 <your-server>
```

然后在浏览器打开 `http://127.0.0.1:3001`，进入 **设置 → 账号与签到** 登录即可。

如需对外网开放，建议前置 Nginx + Cloudflare Access 或设置环境变量 `VBY_ACCESS_PASSWORD` 开启内置密码门禁。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `VBY_PORT` | `3000` | 容器内监听端口 |
| `VBY_DATA_DIR` | `/app/data` | SQLite 数据库与图片缓存持久化目录 |
| `VBY_CACHE_MAX_MB` | `1024` | 图片缓存容量上限（MB），超出按 LRU 自动清理 |
| `VBY_ACCESS_PASSWORD` | 空（关闭） | 可选的访问门禁密码 |
| `RUST_LOG` | `info,vby_lake_server=info` | 服务端日志级别 |

## 致谢

- 架构与界面交互参考 [ppxb/jm-boom](https://github.com/ppxb/jm-boom)
- 接口调研参考 [twtstudio/WePeiYang-Flutter](https://github.com/twtstudio/WePeiYang-Flutter) 与 [Abobo7/qnhd-web](https://github.com/Abobo7/qnhd-web)

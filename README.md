# www.sycamoreagritech.com

Sycamore Agritech Limited（盛楷农业科技有限公司）官网。静态网站，托管在 GitHub Pages，域名解析在阿里云。

## 网站结构

每种语言一套独立页面（方便 Google 分别收录）：

| 页面 | English | 中文 | Français | Português |
|---|---|---|---|---|
| 首页 | `/` | `/zh/` | `/fr/` | `/pt/` |
| 农机租赁 | `/machinery-hire/` | `/zh/machinery-hire/` | `/fr/machinery-hire/` | `/pt/machinery-hire/` |
| 农产品贸易 | `/agricultural-products/` | `/zh/agricultural-products/` | `/fr/agricultural-products/` | `/pt/agricultural-products/` |

这些 HTML 文件以及 `404.html`、`sitemap.xml`、`robots.txt` 都由 `_src/build.py` **自动生成，不要直接改**。

## 修改内容

```
_src/content.json        中文和英文文案（每条 {zh, en, note}）
_src/i18n/fr.json        法语文案
_src/i18n/pt.json        葡萄牙语文案
_src/trade-data.json     农产品目录分类和供应月份
_src/layout.html         页头、页脚等公共部分
_src/pages/*.html        各页面正文（home / hire / trade / 404）
_src/partials/*.html     多个页面共用的片段（联系表单、农时图等）
assets/style.css         样式
assets/main.js           菜单、语言提示、图片放大、询价表单
assets/img/              网站照片（WebP + JPEG）
```

改完后运行：

```bash
python3 _src/build.py
```

构建会提示缺少的法语或葡萄牙语文案，也会检查公司名称有没有写全（必须写 "Sycamore Agritech Limited"，中文页使用「盛楷农业科技有限公司」）。

本地预览：`python3 -m http.server 8737`，然后打开 http://localhost:8737

## 发布

`main` 分支会直接发布到线上，建议先建分支、提 PR，确认后再合并。

```bash
git checkout -b <分支名>
python3 _src/build.py
git add -A && git commit -m "..."
git push -u origin <分支名>
gh pr create
```

## 域名与邮箱（阿里云）

- 网站：主网址是 `www.sycamoreagritech.com`（`CNAME` 文件），不带 www 的 `sycamoreagritech.com` 会自动跳转过来。A 记录指向 GitHub Pages（185.199.108–111.153），`www` CNAME 指向 `afridavvv.github.io`，已强制 HTTPS。网页里的网址统一写成 `www.sycamoreagritech.com`；邮箱地址仍是 `@sycamoreagritech.com`，不加 www。
- 邮箱：阿里邮箱免费版，MX / SPF / DKIM / DMARC 均已配置并验证通过。管理员账号 `postmaster@sycamoreagritech.com`。
- 网站对外只公布 `reception@sycamoreagritech.com`：页脚、联系方式、贸易页按钮、询价表单和结构化数据都用这个地址。要改联系邮箱，需同时改 `_src/layout.html`、`_src/partials/contact.html`、`_src/pages/trade.html`、`_src/build.py` 和 `assets/main.js`。
- Google Search Console 通过解析里的 `google-site-verification` TXT 记录验证网域所有权，**不要删除这条记录**。网站地图已提交。

## 产品采购指南、询盘与目录

- 四语采购指南使用 `_src/pages/product.html`，页面清单由 `_src/build.py` 的 `GUIDES` 提供。产品名称、采购建议、收获期、供应期共用已有的文案和农时数据。
- `_src/partials/contact.html` 和 `assets/main.js` 在访客浏览器中整理询盘。邮箱和电话至少填写一项。客户点击提交后，只有收件数据库确认写入并返回 SAL 编号，页面才显示成功。网络故障可重试，或者通过邮件、复制草稿或 WhatsApp 联系。后面三种方式不会自动进入数据库。
- 发布前请同步检查英文目录 `assets/Sycamore-Catalogue.pdf`，目录为静态文件。首页使用 `*-card.webp` 缩略图和 `hero-pivot-wheat-mobile.webp`，图库继续使用原图。
- 检查四语下的产品、设备预选及切换后草稿内容，核对目录下载、语言提示、导航、移动设备上表单的必填提示。样式与脚本 URL 按内容自动更新版本。

## 网站独立询盘后台

- 新项目中运行一次 `_src/inbox/001_enquiries.sql`，然后部署 `_src/inbox/index.ts` 作为公开的 `enquiry` Edge Function。网页访客无需账号，函数使用官网来源白名单、字段校验、限流和请求编号去重。数据库禁止匿名和普通用户直接访问。只有项目工作人员通过 Supabase Table Editor 登录后可管理记录。
- GitHub Pages 发布只更新网站，SQL 和 Edge Function 独立部署。函数的 `verify_jwt` 为 false，仅允许访客提交，不提供读取接口。需要在 Supabase 设置独立的随机 `RATE_SALT`。禁止将服务端密钥放入前端、日志、构建文件或仓库。
- 若更改产品或机型代号，请同步检查 Edge Function 映射。若更改官网域名、路径或后台，请同步调整函数来源、路径校验、网站隐私说明与前端提交地址。WhatsApp 使用 `https://wa.me/265999947228`，不拼接客户姓名、联系方式或询盘正文。
- 新询盘状态为 `new`，检查 `public.enquiries` 表并更新 `status`、`staff_notes`、`assigned_to`。禁止向公众开放此表的读取、写入或导出权限。

### 新询盘通知

- 独立部署 `_src/inbox/notify.ts` 为 `notify-enquiry`。关闭平台 JWT 校验，函数只接受持有私有调度密钥的 POST。为此项目单独生成高强度随机值（至少 40 个字符），在 Edge Secrets 中命名为 `SAL_NOTIFY_KEY`，在数据库 Vault 中命名为 `sal_notify_key`。核对目标项目和后台链接，运行一次 `_src/inbox/002_notifications.sql`。勿把该值写入迁移文件。
- 数据库为每条新增询盘创建两条独立的通知记录。Cron 每分钟检查到期任务，有任务才调用函数。缺少配置的渠道每五分钟复查。启用后会处理仍在等待的记录，已关闭、成交或标为垃圾的询盘会跳过。实际接收情况需另行验证。
- 阿里邮箱使用 `SAL_SMTP_PASSWORD`（指定收件邮箱的 SMTP 授权码）。Meta 使用 `SAL_WA_TOKEN`、`SAL_WA_PHONE_ID`（发送方号码 ID）、`SAL_WA_TEMPLATE` 和 `SAL_WA_LANGUAGE`。模板正文只有一个位置变量，内容为询盘编号。所有凭据均在 Edge Secrets 中设置。
- 在 Table Editor 查看 `enquiry_notifications`。临时故障最多尝试五次。结果不明时先检查供应商记录，以免重复发送。使用 Node 22.13+ 执行 `node --test _src/inbox/notify.test.mjs` 测试模拟服务。

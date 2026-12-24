# Contributing / 投稿

Recommend a work with the form on the site ([English](https://remixmuseum.vercel.app/en/submit/) · [中文](https://remixmuseum.vercel.app/zh/submit/)); no account is needed. As a backup, use the [GitHub issue form](../../issues/new?template=submit-remix.yml), or open a pull request with a YAML file in `data/remixes/` named after its stable ID. Link to the creator's original post and identify the platform, creator, verification date, rights basis, bilingual title and commentary, and tags. Choose exactly one of `ai-generated`, `human-made`, and `unknown`; include `kind_evidence`, `creatorProfile`, and `postedAt` when known. Use `example: true` only for placeholders. See an existing file in `data/remixes/` for the format.

Use `sourceType: collected` for work by others and `self-generated` for your own AI work. For a collected work, add `image_source_url` with the HTTPS image URL from its original post when available. The build downloads and converts it; if it fails, the original display falls back to a link. Never commit third-party images. Self-generated images use `display: self-hosted` and a local WebP `image` path. Human-made entries require `display: self-hosted` and a `permission` object with an `evidence` URL and `date` for public reuse. Original artwork images require a verified public-domain source and a WebP file in `public/art/`.

Install `curl` before building. Run `npm ci`, `npm run readme`, `npm run check`, and `npm run build`. The check validates the data and confirms that the generated README section is current.

推荐作品请用网站上的投稿表单（[中文](https://remixmuseum.vercel.app/zh/submit/) · [English](https://remixmuseum.vercel.app/en/submit/)），无需注册。备用方式：使用 [GitHub issue 表单](../../issues/new?template=submit-remix.yml)，或在 `data/remixes/` 添加以稳定 ID 命名的 YAML 文件并提交 PR。填写双语标题和短评、作者、原帖、平台、核验日期、授权依据和标签；`ai-generated`、`human-made` 与 `unknown` 三选一；已知时填写 `creatorProfile` 和 `postedAt`。占位条目使用 `example: true`。格式参见 `data/remixes/` 中的已有文件。

他人作品使用 `sourceType: collected`，自己生成的 AI 作品使用 `self-generated`。找到原帖图片的 HTTPS 地址时，在 `image_source_url` 中填写；构建会下载转换图片，失败时回退到原帖外链。不要提交第三方图片。人类作品须使用 `display: self-hosted` 并通过 `permission` 对象的 `evidence` 链接和 `date` 记录公开转载许可。原作图片须有经过核实的公版来源，并以 WebP 放入 `public/art/`。构建前须安装 `curl`。更新数据后运行上述命令。

## Reviewing submissions (maintainers) / 审核投稿（维护者）

On-site submissions are only readable with the database connection string. Pull it into a git-ignored file, review, then delete the file. Submitted links and text are untrusted: open links with care. `approve` only records the decision; publish by adding the YAML entry yourself.

站内投稿只能凭数据库连接串读取。把它拉到已被 git 忽略的文件里，审核完后删除该文件。投稿的链接和文字不可信，打开链接请谨慎。`approve` 只记录审核结果；要上站仍需自己添加 YAML 条目。

```sh
vercel env pull .env.production.local --environment=production
node --env-file=.env.production.local scripts/submissions.mjs list                    # pending / 待审
node --env-file=.env.production.local scripts/submissions.mjs list --status all       # pending|approved|rejected|all
node --env-file=.env.production.local scripts/submissions.mjs approve 3
node --env-file=.env.production.local scripts/submissions.mjs reject 3
node --env-file=.env.production.local scripts/submissions.mjs delete 3                # erase / 删除
rm .env.production.local
```

The command reads `DATABASE_URL` (or `POSTGRES_URL`) and works on production data unless you add `--env preview` or `--env development`.

命令从环境变量 `DATABASE_URL`（或 `POSTGRES_URL`）读取连接串，默认操作正式数据；加 `--env preview` 或 `--env development` 切换。

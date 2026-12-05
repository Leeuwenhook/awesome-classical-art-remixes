# Contributing / 投稿

Submit an idea using the [submission form](../../issues/new?template=submit-remix.yml), or open a pull request with a YAML file in `data/remixes/` named after its stable ID. Link to the creator's original post and identify the platform, creator, verification date, rights basis, bilingual title and commentary, and tags. Choose exactly one of `ai-generated`, `human-made`, and `unknown`; include `creatorProfile` and `postedAt` when known. Use `example: true` only for placeholders. See an existing file in `data/remixes/` for the format.

Use `sourceType: collected` for work by others and `self-generated` for your own AI work. Prefer `display: embed` for collected AI posts on X, Instagram, and Reddit; use those exact platform names and a direct post URL. `link-only` is available when an embed is unavailable. Self-generated images use `display: self-hosted` and a local WebP `image` path. Human-made entries require `display: self-hosted`, an HTTPS `image` URL hosted outside this repository, and `permission` with an `evidence` URL and `date` recording public reuse permission. Never commit third-party remix images. Original artwork images require a verified public-domain source and a WebP file in `public/art/`. Add original metadata to `data/artworks.yaml`.

Run `npm ci`, `npm run readme`, `npm run check`, and `npm run build`. The check validates the data and confirms that the generated README section is current.

使用[投稿表单](../../issues/new?template=submit-remix.yml)，或在 `data/remixes/` 添加以稳定 ID 命名的 YAML 文件并提交 PR。填写双语标题和短评、作者、原帖、平台、核验日期、授权依据和标签；`ai-generated`、`human-made` 与 `unknown` 三选一；已知时填写 `creatorProfile` 和 `postedAt`。占位条目使用 `example: true`。格式参见 `data/remixes/` 中的已有文件。

他人作品使用 `sourceType: collected`，自己生成的 AI 作品使用 `self-generated`。他人的 AI 作品优先使用 X、Instagram 或 Reddit 官方嵌入；无法嵌入时可使用链接。人类作品必须展示图片并填写公开转载许可的证据链接和日期，图片使用仓库以外的 HTTPS 地址。不要提交第三方二创图片。原作图片须有经过核实的公版来源，并以 WebP 放入 `public/art/`。更新数据后运行上述命令。

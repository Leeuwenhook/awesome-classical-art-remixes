# Corrections and removal / 更正与下架

To request a correction or removal, use the [request form](../../issues/new?template=takedown.yml). Identify the entry and explain the requested change. Include a way to verify your relationship to the work; do not post sensitive personal information in a public issue.

Maintainers aim to acknowledge and act on requests within 48 hours. They may temporarily remove an entry while checking a claim. This is a response target, not a guarantee. If a request contains private information, contact the maintainers through the private reporting options on the GitHub repository instead of posting it publicly.

请通过[请求表单](../../issues/new?template=takedown.yml)提供条目链接和所需更正或下架的说明，并提供可核实权利关系的方式。请勿在公开 issue 中填写敏感个人信息；涉及隐私时请使用仓库的 GitHub 私密报告渠道。

维护者的目标是在 48 小时内确认并处理请求，并可能在核实期间暂时移除条目。此时间为处理目标，不构成保证。

Maintainers remove a work by deleting its YAML entry from `data/remixes/` running `npm run readme`, and rebuilding the site. For collected works, the build recreates the deployed image directory from the remaining entries, so the removed image is not included in the next deployment. For a self-generated work with a committed image in `public/art/`, also delete the image if no other entry uses it.

维护者删除 `data/remixes/` 中对应的 YAML 条目运行 `npm run readme` 并重新构建，即可下架作品。对于转载作品，构建会根据剩余条目重新生成图片目录，下次部署不再包含已下架图片。若自生成作品的图片已提交至 `public/art/`，且没有其他条目使用，也须删除该图片。

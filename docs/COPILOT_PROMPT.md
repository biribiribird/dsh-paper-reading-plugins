请帮我把当前本地项目发布到 GitHub,创建远程仓库并推送。

## 项目信息
- 项目名:paper-reading-plugins
- 简介:Paper Reader,DeepSeek Harness (DSH) 的中英逐句对照论文阅读插件。左侧中文译文,右侧原版 PDF,点击句子即可定位原文。
- 可见性:public
- 本地路径:当前工作区根目录,已经是 git 仓库,默认分支 `main`,已有一次初始提交。
- 许可证:MIT(已有 LICENSE 文件)

## 请按顺序执行
1. 先运行 `git status` 和 `git log --oneline`,确认工作区干净、分支为 `main`。如有未提交的改动,先告诉我,不要擅自提交。
2. 检查 `gh auth status`。如果没有登录,提示我执行 `gh auth login`,不要自己处理凭据。
3. 用 GitHub CLI 创建远程仓库并推送:
   `gh repo create paper-reading-plugins --public --source=. --remote=origin --push --description "DSH 中英逐句对照论文阅读插件:左侧中文译文,右侧原版 PDF,点击句子定位原文"`
   如果同名仓库已存在,停下来问我,不要覆盖或强推。
4. 给仓库添加 topics:`deepseek`、`paper-reader`、`pdf`、`translation`、`bilingual`、`plugin`、`chinese`。
5. 验证:运行 `git remote -v` 和 `git status -sb`,确认本地 `main` 已跟踪 `origin/main`,并输出仓库 URL。

## 约束
- 只维护代码。`.gitignore` 已排除 `.dsh-paper-reader/` 和 `uploads/` 下的 PDF,不要提交任何论文 PDF 或运行时数据。
- 不要使用 `--force`,不要修改已有提交历史。
- 不要改动源代码文件。
- 每一步执行前简述要做什么,出错时给出原因和修复建议,然后等我确认。

## 完成后请告诉我
- 仓库 URL
- 推送的分支和提交数
- 我还需要手动补充的内容:`docs/images/` 里的截图和 GIF,README 中的 `<你的用户名>` 占位符

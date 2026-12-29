# 开发与验证

使用 Node.js 22 或以上版本。在仓库根目录运行以下命令。

```sh
npm ci
npm run check
npm run test:orca
```

`orca` 包含 Worker 和面板入口。根目录的 `orca-plugin.json` 声明插件权限和面板，浏览器测试位于 `test`。业务逻辑位于 `client` 和 `server`，跨进程请求与返回值由 `shared` 中的 Zod 协议校验。

修改界面后请检查中英文、亮暗主题、窄面板和会话切换。原生聊天功能需要配套的 Orca 开发版，详见 [README](README.md)。

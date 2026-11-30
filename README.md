# ONS SaveData Studio

因为 ONS 的烂系统跳过太麻烦，所以有了本项目。

本项目支持在像千恋万花一样的流程图 UI 中便捷地生成 Tyranor-next 可导入的 ONS 旮旯给木存档文件🤓😋。

```bash
node test/verify.mjs <游戏目录>        # 解析/行号/存档 round-trip 自检
node test/flow.mjs <游戏目录>          # 控制流图 + 每个分支的线路猜测自检
node scripts/build.mjs                # 打包成单文件 dist/index.html
```


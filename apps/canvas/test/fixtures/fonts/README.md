# Canvas 字体 fixtures（B1/B4）

仅用于测试；不随 Canvas 站点分发。

| 文件 | 来源 | 许可 | 用途 |
| --- | --- | --- | --- |
| `inter.ttf` | Inter（Google Fonts / rsms/inter） | OFL-1.1 | TTF 解析 |
| `inter.woff` | 由 `inter.ttf` 用 fontTools 转码 | OFL-1.1 | WOFF 解析 |
| `inter.woff2` | Inter（Google Fonts） | OFL-1.1 | WOFF2 解析 |
| `source-sans-3.otf` | Adobe Source Sans 3 release OTF | OFL-1.1 | OTF/CFF 解析 |
| `corrupt.woff2` | 伪造 `wOF2` 头 + 随机字节 | — | 损坏字体错误 |
| `not-a-font.ttf` | 文本字节 | — | 非字体错误 |
| `empty.ttf` | 0 字节 | — | 空文件错误 |

OFL 全文见 `apps/canvas/third-party/fonts/`。测试不得依赖境外 CDN。

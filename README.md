# web_fetch 按域名跳过 TLS 证书校验 / Per-domain TLS bypass for web_fetch

中文 | [English](README.en.md)

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/v1.1/versions/MITNC-1.0/LICENSE)
[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

## 功能概览

按域名跳过 `web_fetch` 的 TLS 证书校验——仅限你列出的域名，且只作用于 Harness
宿主进程内部。`web_fetch` 默认会对每个 HTTPS 请求校验证书；该插件通常用于反向
代理，例如经自行部署的 TLS 拦截代理或内网穿透工具访问站点。

Skip TLS certificate verification for `web_fetch` on the domains you list:
normally `web_fetch` verifies certificates for every HTTPS request; this
plugin makes the check skippable — but only inside the Harness host process.
It is typically used with reverse proxies — for example, when reaching sites
through a self-hosted TLS-intercepting proxy or an intranet tunneling tool.

## ⚠️ 安全提示

**请仅在已确认安全的情形下使用本插件。** 跳过证书校验意味着所列域名失去防中
间人拦截的保护——例如，当流量经你自行部署并掌控的反向代理、内网穿透工具或
其他可信中间层转发时方可使用。请勿在不信任的网络环境中启用，也不要把不受你
控制的域名加入列表。

如果证书错误来自企业的 TLS 拦截代理，请优先通过 `NODE_EXTRA_CA_CERTS` 安装
该代理的 CA 证书；本插件只是在该方案不可行时的兜底选择。

## 安装

```sh
dsh plugin add github:Alneys/dsh-web-fetch-tls-bypass
```

## 功能

![启用插件前后 web_fetch 请求的对比：启用前证书校验失败，启用后正常返回](compare.png)

- 在插件的生命周期内包装 `tls.connect`（undici 为每个 HTTPS 连接调用的唯一
  函数，无论直连还是经代理隧道）。
- 目标主机名匹配所配置域名的连接——域名本身或其任意子域名，`NO_PROXY` 风格
  ——会被注入 `rejectUnauthorized: false`，证书错误不再导致请求失败。
- 其他所有连接（包括同一请求触及的其他主机）仍进行完整的证书校验。
- 卸载插件会恢复原函数。`domains` 是 volatile 配置项：在白名单卡片中增删域名
  即时生效，不会触发插件重组或重启。

## 配置

推荐在 Plugin Manager 中打开本 bundle 的详情页，用「域名白名单」卡片编辑：
在输入框中输入域名并回车（或点「添加」）即可加入白名单，点条目上的 × 移除；
每次修改立即保存并生效，无需重启。

也可以直接编辑 bundle 的 `cordis.patch.yml` 中的 `domains` 列表（Plugin Manager →
该 bundle → 补丁行 `dsh-web-fetch-tls-bypass`）：

```yaml
config:
  domains:
    - github.com
    - githubusercontent.com
    - githubassets.com
    - github.io
    - huggingface.co
    - hf.co
    - docker.com
    - docker.io
```

上面 8 个域名也是 `domains` 键缺省时的默认值。条目不区分大小写；接受并忽略
前导的 `*.` 或 `.`。每个条目匹配域名本身及其全部子域名。

## 工作原理

`dsh-web-fetch-http` 通过 undici 的全局 dispatcher 发起抓取；undici 的连接
器（`lib/core/connect.js`）用 `require` 解析 `node:tls`，并在调用时执行
`tls.connect({...})`——直连与 `ProxyAgent` 隧道连接皆如此。只补丁这一个属性
即可同时拦截两条路径，而不触碰 dispatcher、代理策略或 web seam。补丁会记录本
次激活之前生效的 `tls.connect`，因此在后入先出的卸载方式下，叠加的激活能逐层
干净地展开、始终还原正确的调用链，记录失败也绝不会影响连接。

## 许可

[MIT + NO CLAUDE License（MITNC-1.0）](https://github.com/the-shop/mitnc/blob/v1.1/versions/MITNC-1.0/LICENSE)

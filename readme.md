# noVNC接続
http://127.0.0.1:6080/vnc.html
# 自動再接続有効・1秒間隔
http://127.0.0.1:6080/vnc.html?autoconnect=true&resize=scale&reconnect=true&reconnect_delay=1000

## Playwrightリモート接続（Phase 4.9）

- 自動割り当て: `ws://<portal-host>:6080/playwright/auto/`
- Workspace指定: `ws://<portal-host>:6080/playwright/workspace01/`
- 同一Dockerネットワークからの直接接続: `ws://workspace01:3000/`

Pythonの `PLAYWRIGHT_REMOTE_URL` に上記のURLを設定する。
`browser.close()` またはPlaywrightセッション終了で接続枠を解放する。

Workspaceごとのゲート（3000）がリモートWebSocketを1本に制限する。
Codegen操作中（VNC接続中）の新規リモート接続はHTTP 503で拒否する。
自動割り当てではNginxが別Workspaceへの接続を試み、全Workspace使用中なら
HTTP 503となる（障害時は502/504の場合もある）。待ち行列は用意しない。
実際のPlaywright Server（3001）はコンテナ内部のlocalhostのみで待ち受ける。

リモート実行中にnoVNCから閲覧・操作できる点は従来どおり。
自動割り当てではクライアントにWorkspace名が返らないため、閲覧対象を
あらかじめ決めたい場合はWorkspace指定接続を使う。
排他単位はWebSocket接続であり、1接続内の複数BrowserContextは制限しない。
VNCの接続開始とリモートの予約は別プロセスのため、厳密な同時開始の
排他は保証しない。認証・ユーザーごとの閲覧制限は未実装。

自動割り当ての動的DNS解決にはNginx 1.27.3以降が必要。

#!/bin/sh

set -eu

WORKSPACE_COUNT="${WORKSPACE_COUNT:-3}"
WORKSPACE_DNS_MODE="${WORKSPACE_DNS_MODE:-compose}"
WORKSPACE_SERVICE="${WORKSPACE_SERVICE:-workspace}"

case "$WORKSPACE_COUNT" in
    ''|*[!0-9]*)
        echo "Invalid WORKSPACE_COUNT" >&2
        exit 1
        ;;
esac

if [ "$WORKSPACE_COUNT" -lt 1 ]; then
    echo "WORKSPACE_COUNT must be greater than 0" >&2
    exit 1
fi

case "$WORKSPACE_DNS_MODE" in
    compose|statefulset)
        ;;
    *)
        echo "Invalid WORKSPACE_DNS_MODE" >&2
        exit 1
        ;;
esac

# 実行環境のDNSサーバーを取得
DNS_RESOLVER=$(awk '
    $1 == "nameserver" {
        if ($2 ~ /:/)
            print "[" $2 "]"
        else
            print $2
        exit
    }
' /etc/resolv.conf)

if [ -z "$DNS_RESOLVER" ]; then
    echo "DNS resolver not found" >&2
    exit 1
fi

mkdir -p /tmp/portal/html

cp /opt/portal/index.html /tmp/portal/html/index.html

# Portal画面用の設定
cat > /tmp/portal/html/config.js <<EOF
window.PORTAL_CONFIG = {
    workspaceCount: ${WORKSPACE_COUNT}
};
EOF

# WorkspaceごとのNginx設定を生成
LOCATIONS=""
PLAYWRIGHT_UPSTREAM=""

i=1

while [ "$i" -le "$WORKSPACE_COUNT" ]; do

    NUM=$(printf '%02d' "$i")
    NAME="workspace${NUM}"

    if [ "$WORKSPACE_DNS_MODE" = "statefulset" ]; then
        ORDINAL=$((i - 1))
        HOST="${WORKSPACE_SERVICE}-${ORDINAL}.${WORKSPACE_SERVICE}"
    else
        HOST="$NAME"
    fi

    PLAYWRIGHT_UPSTREAM="${PLAYWRIGHT_UPSTREAM}
        server ${HOST}:3000 resolve max_fails=0;"

    BLOCK=$(cat <<EOF

    location /${NAME}/ {
        set \$backend ${HOST}:6080;
        rewrite ^/${NAME}/(.*)\$ /\$1 break;
        proxy_pass http://\$backend;
    }

    location = /api/${NAME}/status {
        set \$backend ${HOST}:6081;
        proxy_pass http://\$backend/status;
        proxy_connect_timeout 2s;
        proxy_read_timeout 3s;
    }
    location /playwright/${NAME}/ {
        set \$playwright_backend ${HOST}:3000;
        rewrite ^/playwright/${NAME}/(.*)\$ /\$1 break;
        proxy_pass http://\$playwright_backend;
    }

EOF
)

    LOCATIONS="${LOCATIONS}
${BLOCK}"

    i=$((i + 1))
done

export DNS_RESOLVER
export LOCATIONS
export PLAYWRIGHT_UPSTREAM

envsubst '${DNS_RESOLVER} ${LOCATIONS} ${PLAYWRIGHT_UPSTREAM}' \
    < /opt/portal/nginx.conf.template \
    > /tmp/portal/nginx.conf

echo "Workspace count: ${WORKSPACE_COUNT}"
echo "DNS mode: ${WORKSPACE_DNS_MODE}"
echo "DNS resolver: ${DNS_RESOLVER}"

nginx -t -c /tmp/portal/nginx.conf

exec nginx \
    -c /tmp/portal/nginx.conf \
    -g 'daemon off;'
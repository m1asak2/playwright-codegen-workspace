FROM nginx:alpine

ENV WORKSPACE_COUNT=3 \
  WORKSPACE_DNS_MODE=compose \
  WORKSPACE_SERVICE=workspace

COPY nginx.conf.template /opt/portal/nginx.conf.template
COPY index.html /opt/portal/index.html
COPY entrypoint.sh /usr/local/bin/portal-entrypoint.sh

RUN chmod 755 /usr/local/bin/portal-entrypoint.sh

EXPOSE 8080

USER 1000:0

ENTRYPOINT ["/bin/sh", "/usr/local/bin/portal-entrypoint.sh"]
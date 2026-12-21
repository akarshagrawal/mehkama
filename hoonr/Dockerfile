FROM nginx:1.28-alpine
COPY office.conf /etc/nginx/conf.d/default.conf
COPY --chown=nginx:nginx .generated/public/ /usr/share/nginx/html/hoonr/
COPY --chown=nginx:nginx web/ /usr/share/nginx/html/hoonr/

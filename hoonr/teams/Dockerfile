ARG WA_VERSION
FROM thecodingmachine/workadventure-play:${WA_VERSION}
WORKDIR /home/node/teams
COPY --chown=node:node server.mjs graph.mjs ./
HEALTHCHECK --interval=30s --timeout=4s CMD curl -fsS http://localhost:3030/ms/status || exit 1
CMD ["node", "server.mjs"]

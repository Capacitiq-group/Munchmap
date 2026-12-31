# PocketBase with the MunchMap schema + immutability hooks baked in.
# Build:  docker build -f deploy/pocketbase.Dockerfile -t munchmap-pocketbase .
# The DB lives in the pb_data volume; schema is imported by bootstrap.
FROM alpine:3.20
ARG PB_VERSION=0.29.3
RUN apk add --no-cache unzip curl ca-certificates \
 && curl -sL -o /tmp/pb.zip "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_amd64.zip" \
 && unzip -o /tmp/pb.zip -d /usr/local/bin && chmod +x /usr/local/bin/pocketbase \
 && rm /tmp/pb.zip
RUN mkdir -p /pb/pb_data /pb/pb_hooks /pb/pb_migrations
COPY database/pocketbase/pb_hooks/*.pb.js /pb/pb_hooks/
COPY database/pocketbase/pb_migrations/ /pb/pb_migrations/
WORKDIR /pb
EXPOSE 8090
CMD ["pocketbase", "serve", "--http=0.0.0.0:8090", "--dir=/pb/pb_data", "--hooksDir=/pb/pb_hooks", "--migrationsDir=/pb/pb_migrations"]

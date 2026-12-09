FROM eclipse-temurin:21-jdk-jammy

# No ffmpeg here - unlike the main SuperMeBE backend, this server does no video/file
# processing, so there's nothing for it to compress.

WORKDIR /app

COPY auth-server.jar app.jar

ENTRYPOINT ["java", "-jar", "app.jar", "--spring.profiles.active=prod"]

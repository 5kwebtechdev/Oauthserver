FROM eclipse-temurin:21-jdk-jammy

# Container clock in IST - both the OS clock (for `date`/cron-adjacent tooling) and the JVM's
# own default zone (for LocalDateTime.now()/ZoneId.systemDefault()), which otherwise defaults to
# UTC and silently mis-stamps timestamps this service writes (e.g. last-active tracking).
RUN apt-get update && apt-get install -y --no-install-recommends tzdata \
    && rm -rf /var/lib/apt/lists/*
ENV TZ=Asia/Kolkata
RUN ln -snf /usr/share/zoneinfo/$TZ /etc/localtime && echo $TZ > /etc/timezone

WORKDIR /app

COPY target/auth-server.jar app.jar

EXPOSE 9000

ENTRYPOINT ["java", "-Duser.timezone=Asia/Kolkata", "-jar", "app.jar", "--spring.profiles.active=prod"]

FROM eclipse-temurin:21-jdk-jammy

WORKDIR /app

COPY target/auth-server.jar app.jar

EXPOSE 9000

ENTRYPOINT ["java", "-jar", "app.jar", "--spring.profiles.active=prod"]

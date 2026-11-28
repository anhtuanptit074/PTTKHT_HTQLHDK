FROM mcr.microsoft.com/dotnet/sdk:11.0.100@sha256:2794448a07118a6eaf00f29ab5d2bf44928517ce5ff86505a63a69230374f599 AS build
WORKDIR /source
COPY global.json Directory.Build.props NuGet.Config ./
COPY src/backend/Htqlhdk.Core/Htqlhdk.Core.csproj src/backend/Htqlhdk.Core/
COPY src/backend/Htqlhdk.Api/Htqlhdk.Api.csproj src/backend/Htqlhdk.Api/
RUN dotnet restore src/backend/Htqlhdk.Api/Htqlhdk.Api.csproj
COPY src/backend/Htqlhdk.Core/ src/backend/Htqlhdk.Core/
COPY src/backend/Htqlhdk.Api/ src/backend/Htqlhdk.Api/
COPY ops/core-migrations/ ops/core-migrations/
RUN dotnet publish src/backend/Htqlhdk.Api/Htqlhdk.Api.csproj -c Release --no-restore -o /out

FROM mcr.microsoft.com/dotnet/aspnet:10.0@sha256:aac50ceef10391e78a899e3d2ccd00bbafa2dcb56ccf4586cbccf00edb84fc21
WORKDIR /app
COPY --from=build /out/ ./
ENV ASPNETCORE_ENVIRONMENT=Production DOTNET_ENVIRONMENT=Production HTQLHDK_ENVIRONMENT=Production HTQLHDK_SCHEMA_MODEL=core13
USER $APP_UID
EXPOSE 10000
ENTRYPOINT ["dotnet", "Htqlhdk.Api.dll"]
CMD ["--urls", "http://0.0.0.0:10000"]

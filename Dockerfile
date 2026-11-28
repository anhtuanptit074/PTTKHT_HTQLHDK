FROM mcr.microsoft.com/dotnet/sdk:10.0.400@sha256:4beef5b8919dcaa2dc924233bd069257e883cc7a061e09088a97d152d6a48510 AS build
WORKDIR /source
COPY global.json Directory.Build.props NuGet.Config ./
COPY src/backend/Htqlhdk.Core/Htqlhdk.Core.csproj src/backend/Htqlhdk.Core/
COPY src/backend/Htqlhdk.Api/Htqlhdk.Api.csproj src/backend/Htqlhdk.Api/
RUN dotnet restore src/backend/Htqlhdk.Api/Htqlhdk.Api.csproj
COPY src/backend/Htqlhdk.Core/ src/backend/Htqlhdk.Core/
COPY src/backend/Htqlhdk.Api/ src/backend/Htqlhdk.Api/
COPY ops/core-migrations/ ops/core-migrations/
RUN dotnet publish src/backend/Htqlhdk.Api/Htqlhdk.Api.csproj -c Release --no-restore -o /out

FROM mcr.microsoft.com/dotnet/aspnet:11.0@sha256:ca396ece3f2a2e62c7a03f1d7d710b8bc7e8c9dea5597d091178d9f5bfca13f0
WORKDIR /app
COPY --from=build /out/ ./
ENV ASPNETCORE_ENVIRONMENT=Production DOTNET_ENVIRONMENT=Production HTQLHDK_ENVIRONMENT=Production HTQLHDK_SCHEMA_MODEL=core13
USER $APP_UID
EXPOSE 10000
ENTRYPOINT ["dotnet", "Htqlhdk.Api.dll"]
CMD ["--urls", "http://0.0.0.0:10000"]

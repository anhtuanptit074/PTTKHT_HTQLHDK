using Htqlhdk.Core;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Npgsql;

namespace Htqlhdk.Worker;

public sealed class OwnershipVerificationWorker(WebsiteOwnershipProcessor queue, ILogger<OwnershipVerificationWorker> logger) : BackgroundService
{
    private static readonly Action<ILogger, string, Exception?> FailureLog = LoggerMessage.Define<string>(LogLevel.Warning,
        new EventId(1401, "OwnershipCheck"), "Ownership verification interrupted: {Type}");

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try { if (await queue.ProcessOneAsync(stoppingToken)) { continue; } }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception exception) when (exception is NpgsqlException or IOException or BusinessException or InvalidOperationException)
            { FailureLog(logger, exception.GetType().Name, null); }
            await Task.Delay(TimeSpan.FromSeconds(3), stoppingToken);
        }
    }
}

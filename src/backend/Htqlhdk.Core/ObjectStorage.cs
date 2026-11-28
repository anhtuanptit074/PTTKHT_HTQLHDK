using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;

namespace Htqlhdk.Core;

public interface IObjectStorage
{
    Task PutAsync(string name, byte[] content, CancellationToken ct);
    Task<byte[]> GetAsync(string name, CancellationToken ct);
    Task DeleteAsync(string name, CancellationToken ct);
    Task<IReadOnlyList<string>> ListAsync(string objectPrefix, CancellationToken ct);
}

public sealed class FileObjectStorage : IObjectStorage
{
    private readonly string root;
    public FileObjectStorage(string root)
    {
        this.root = Path.GetFullPath(root);
        Directory.CreateDirectory(this.root);
    }
    private string Resolve(string name)
    {
        string path = Path.GetFullPath(Path.Combine(root, name));
        if (!path.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.Ordinal)) { throw new IOException("Invalid object name."); }
        return path;
    }
    public async Task PutAsync(string name, byte[] content, CancellationToken ct)
    {
        string path = Resolve(name);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        await File.WriteAllBytesAsync(path, content, ct);
    }
    public Task<byte[]> GetAsync(string name, CancellationToken ct) => File.ReadAllBytesAsync(Resolve(name), ct);
    public Task DeleteAsync(string name, CancellationToken ct) { ct.ThrowIfCancellationRequested(); File.Delete(Resolve(name)); return Task.CompletedTask; }
    public Task<IReadOnlyList<string>> ListAsync(string objectPrefix, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        IReadOnlyList<string> names = Directory.GetFiles(root, "*", SearchOption.AllDirectories)
            .Select(path => Path.GetRelativePath(root, path).Replace('\\', '/'))
            .Where(name => name.StartsWith(objectPrefix, StringComparison.Ordinal)).ToList();
        return Task.FromResult(names);
    }
}

public sealed class S3ObjectStorage(IAmazonS3 client, string bucket, string prefix, bool disablePayloadSigning = false) : IObjectStorage, IDisposable
{
    public void Dispose() => client.Dispose();
    private string Key(string name) => prefix.Trim('/') + "/" + name;
    public async Task PutAsync(string name, byte[] content, CancellationToken ct)
    {
        using MemoryStream stream = new(content, writable: false);
        try
        {
            await client.PutObjectAsync(new PutObjectRequest { BucketName = bucket, Key = Key(name), InputStream = stream,
                ContentType = "application/octet-stream", UseChunkEncoding = false,
                DisablePayloadSigning = disablePayloadSigning, DisableDefaultChecksumValidation = disablePayloadSigning }, ct);
        }
        catch (AmazonServiceException) { throw new IOException("Object storage upload failed."); }
    }
    public async Task<byte[]> GetAsync(string name, CancellationToken ct)
    {
        try
        {
            using GetObjectResponse response = await client.GetObjectAsync(bucket, Key(name), ct);
            using MemoryStream stream = new();
            await response.ResponseStream.CopyToAsync(stream, ct);
            return stream.ToArray();
        }
        catch (AmazonServiceException) { throw new IOException("Object storage download failed."); }
    }
    public async Task DeleteAsync(string name, CancellationToken ct)
    {
        try { await client.DeleteObjectAsync(bucket, Key(name), ct); }
        catch (AmazonServiceException) { throw new IOException("Object storage deletion failed."); }
    }
    public async Task<IReadOnlyList<string>> ListAsync(string objectPrefix, CancellationToken ct)
    {
        List<string> names = [];
        string? continuation = null;
        try
        {
            do
            {
                ListObjectsV2Response response = await client.ListObjectsV2Async(new ListObjectsV2Request {
                    BucketName = bucket, Prefix = Key(objectPrefix), ContinuationToken = continuation }, ct);
                names.AddRange((response.S3Objects ?? []).Select(item => item.Key[(prefix.Trim('/').Length + 1)..]));
                continuation = response.IsTruncated == true ? response.NextContinuationToken : null;
            } while (continuation is not null);
            return names;
        }
        catch (AmazonServiceException) { throw new IOException("Object storage listing failed."); }
    }
}

using System.Text;
using System.Xml.Linq;
using Microsoft.AspNetCore.DataProtection.Repositories;

namespace Htqlhdk.Core;

// Data Protection calls this synchronous interface. Objects are encrypted with the
// provisioned shared key, so key-ring persistence survives an ephemeral API host.
public sealed class SessionKeyRepository(IObjectStorage storage, Protection protection) : IXmlRepository
{
    public IReadOnlyCollection<XElement> GetAllElements()
    {
        IReadOnlyList<string> names = storage.ListAsync("session/", CancellationToken.None).GetAwaiter().GetResult();
        return names.Select(name => XElement.Parse(Encoding.UTF8.GetString(protection.Decrypt(
            storage.GetAsync(name, CancellationToken.None).GetAwaiter().GetResult())))).ToList();
    }
    public void StoreElement(XElement element, string friendlyName)
    {
        string name = "session/" + Guid.NewGuid().ToString("N") + ".xml.enc";
        byte[] encrypted = protection.Encrypt(Encoding.UTF8.GetBytes(element.ToString(SaveOptions.DisableFormatting)));
        storage.PutAsync(name, encrypted, CancellationToken.None).GetAwaiter().GetResult();
    }
}

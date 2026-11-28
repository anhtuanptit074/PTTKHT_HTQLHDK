using System.Text.Json.Nodes;
using Htqlhdk.Core;

namespace Htqlhdk.Worker.Tests;

[TestClass]
public sealed class OwnerRegistrationTests
{
    private static JsonObject Input() => new() { ["username"] = " Customer.One ", ["displayName"] = " Nguyễn Văn An ", ["password"] = "long test passphrase" };
    [TestMethod]
    public void NormalizesIdentityButPreservesPassword()
    {
        JsonObject input = Input(); input["password"] = "  long test passphrase  ";
        OwnerRegistration result = OwnerRegistration.Parse(input);
        Assert.AreEqual("customer.one", result.Username); Assert.AreEqual("Nguyễn Văn An", result.DisplayName);
        Assert.AreEqual("  long test passphrase  ", result.Password);
    }
    [TestMethod]
    public void CannotRequestAnyRoleOrServiceAccount()
    {
        foreach (string field in new[] { "role", "roleCode", "grants", "accountKind", "isActive", "ownerId" })
        {
            JsonObject input = Input(); input[field] = "ADMIN";
            Assert.ThrowsExactly<BusinessException>(() => OwnerRegistration.Parse(input));
        }
    }
    [TestMethod]
    public void RejectsAmbiguousOrOversizedUsernames()
    {
        foreach (string username in new[] { "ab", "name with space", "_starts-with-symbol", "tên", new string('a', 65) })
        {
            JsonObject input = Input(); input["username"] = username;
            Assert.ThrowsExactly<BusinessException>(() => OwnerRegistration.Parse(input));
        }
    }
    [TestMethod]
    public void RejectsShortOrOversizedPasswordAndControlCharactersInName()
    {
        foreach (string password in new[] { "short", new string('x', 257) })
        {
            JsonObject input = Input(); input["password"] = password;
            Assert.ThrowsExactly<BusinessException>(() => OwnerRegistration.Parse(input));
        }
        JsonObject badName = Input(); badName["displayName"] = "Name\nInjected";
        Assert.ThrowsExactly<BusinessException>(() => OwnerRegistration.Parse(badName));
    }
}

import ExpoModulesCore
import LocalAuthentication
import Security

/// The device key behind Face ID confirmations (data model v2, "Security").
///
/// A P-256 key lives in the Secure Enclave and can only sign after the user
/// passes Face ID, Touch ID or the device passcode (`.userPresence`). The
/// private key never leaves the chip; the app registers the public key and
/// the server verifies every signature against it. The Simulator has no
/// Secure Enclave, so there the same key is a software keychain key with the
/// same access control, so the flow can be tested end to end.
public class HelmDeviceKeyModule: Module {
  private static let tag = "com.appelent.helm.device-key".data(using: .utf8)!
  /// The context of the last Face ID, while JavaScript may reuse it.
  private static var confirmed: LAContext?

  public func definition() -> ModuleDefinition {
    Name("HelmDeviceKey")

    /// Whether the device can prompt for Face ID or the passcode at all.
    Function("isSupported") { () -> Bool in
      var error: NSError?
      return LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: &error)
    }

    /// Base64 X9.62 uncompressed public key (65 bytes), creating the key on first use.
    AsyncFunction("getOrCreatePublicKey") { () throws -> String in
      let key = try Self.loadKey(context: nil) ?? Self.createKey()
      guard
        let publicKey = SecKeyCopyPublicKey(key),
        let data = SecKeyCopyExternalRepresentation(publicKey, nil) as Data?
      else {
        throw DeviceKeyException("Could not read the public key.")
      }
      return data.base64EncodedString()
    }

    /// Signs `message` (UTF-8) with the device key. Returns base64 DER.
    ///
    /// With `reuse`, an earlier Face ID of this session signs again without a
    /// prompt: the JavaScript side passes it only while the server's Face ID
    /// window, which started at the last signature it accepted, still runs.
    /// Otherwise, or when there is no earlier Face ID, it asks with `reason`.
    AsyncFunction("sign") { (message: String, reason: String, reuse: Bool, promise: Promise) in
      if reuse, let context = Self.confirmed {
        Self.sign(message, context: context, promise: promise)
        return
      }
      Self.confirmed = nil
      let context = LAContext()
      context.localizedFallbackTitle = nil
      guard let access = Self.accessControl() else {
        promise.reject(DeviceKeyException("Could not create the access control."))
        return
      }
      context.evaluateAccessControl(access, operation: .useKeySign, localizedReason: reason) { ok, error in
        if !ok {
          if let laError = error as? LAError,
             [.userCancel, .appCancel, .systemCancel, .userFallback].contains(laError.code) {
            promise.reject(CancelledException())
          } else {
            promise.reject(DeviceKeyException(error?.localizedDescription ?? "Authentication failed."))
          }
          return
        }
        Self.confirmed = context
        Self.sign(message, context: context, promise: promise)
      }
    }

    /// Forgets the earlier Face ID, so the next `sign` asks again.
    Function("forgetConfirmation") {
      Self.confirmed?.invalidate()
      Self.confirmed = nil
    }

    /// Removes the key, for sign-out; the next registration makes a new one.
    AsyncFunction("deleteKey") { () -> Void in
      Self.confirmed?.invalidate()
      Self.confirmed = nil
      SecItemDelete(Self.keyQuery(context: nil) as CFDictionary)
    }
  }

  private static func sign(_ message: String, context: LAContext, promise: Promise) {
    do {
      guard let key = try loadKey(context: context) else {
        promise.reject(DeviceKeyException("No device key. Register this iPhone again."))
        return
      }
      var signError: Unmanaged<CFError>?
      guard let signature = SecKeyCreateSignature(
        key,
        .ecdsaSignatureMessageX962SHA256,
        Data(message.utf8) as CFData,
        &signError
      ) as Data? else {
        // A reused context can expire; the caller then signs with a new Face ID.
        confirmed = nil
        let reason = signError?.takeRetainedValue().localizedDescription ?? "Signing failed."
        promise.reject(DeviceKeyException(reason))
        return
      }
      promise.resolve(signature.base64EncodedString())
    } catch {
      promise.reject(DeviceKeyException(error.localizedDescription))
    }
  }

  private static func accessControl() -> SecAccessControl? {
    #if targetEnvironment(simulator)
    let flags: SecAccessControlCreateFlags = [.userPresence]
    #else
    let flags: SecAccessControlCreateFlags = [.privateKeyUsage, .userPresence]
    #endif
    return SecAccessControlCreateWithFlags(
      nil,
      kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly,
      flags,
      nil
    )
  }

  private static func keyQuery(context: LAContext?) -> [String: Any] {
    var query: [String: Any] = [
      kSecClass as String: kSecClassKey,
      kSecAttrApplicationTag as String: tag,
      kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
      kSecReturnRef as String: true,
    ]
    if let context {
      query[kSecUseAuthenticationContext as String] = context
    }
    return query
  }

  private static func loadKey(context: LAContext?) throws -> SecKey? {
    var item: CFTypeRef?
    let status = SecItemCopyMatching(keyQuery(context: context) as CFDictionary, &item)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let item else {
      throw DeviceKeyException("Keychain error \(status).")
    }
    return (item as! SecKey)
  }

  private static func createKey() throws -> SecKey {
    guard let access = accessControl() else {
      throw DeviceKeyException("Could not create the access control.")
    }
    var attributes: [String: Any] = [
      kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
      kSecAttrKeySizeInBits as String: 256,
      kSecPrivateKeyAttrs as String: [
        kSecAttrIsPermanent as String: true,
        kSecAttrApplicationTag as String: tag,
        kSecAttrAccessControl as String: access,
      ],
    ]
    #if !targetEnvironment(simulator)
    attributes[kSecAttrTokenID as String] = kSecAttrTokenIDSecureEnclave
    #endif
    var error: Unmanaged<CFError>?
    guard let key = SecKeyCreateRandomKey(attributes as CFDictionary, &error) else {
      let reason = error?.takeRetainedValue().localizedDescription ?? "Could not create the key."
      throw DeviceKeyException(reason)
    }
    return key
  }
}

final class DeviceKeyException: GenericException<String> {
  override var reason: String { param }
}

final class CancelledException: Exception {
  override var code: String { "ERR_CANCELLED" }
  override var reason: String { "The user cancelled." }
}

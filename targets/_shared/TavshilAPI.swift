import Foundation

enum TavshilAPIError: Error, Equatable {
  /// No credentials, or the server answered 401 (the key was revoked). The credentials are already cleared.
  case signedOut
  /// Could not reach the server.
  case offline
  case server(Int)
  case badResponse
}

/// The REST API (`/v1`, `Authorization: Bearer tsk_...`) for the few calls native screens make. Pure Foundation, so it
/// builds for iOS and watchOS. Handlers are thin on the server too: this is the same service layer the app uses.
struct TavshilAPI {
  var credentials: Credentials
  var session: URLSession = .shared
  /// Per request, in seconds. Complications use a short one.
  var timeout: TimeInterval = 15

  /// An API for the stored credentials, or nil when signed out.
  static func current() -> TavshilAPI? {
    CredentialStore.load().map { TavshilAPI(credentials: $0) }
  }

  func shopping() async throws -> ShoppingList {
    ShoppingList(try await send(.get, "/v1/shopping"))
  }

  /// Tick or untick lines. The server answers with the whole updated list.
  func setChecked(_ changes: [(key: String, checked: Bool)]) async throws -> ShoppingList {
    let body = ["check": changes.map { ["key": $0.key, "checked": $0.checked] as [String: Any] }]
    let data = try JSONSerialization.data(withJSONObject: body)
    return ShoppingList(try await send(.patch, "/v1/shopping", body: data))
  }

  func upNext() async throws -> UpNext {
    try await send(.get, "/v1/up-next")
  }

  /// The same answer plus its raw JSON, for the widget's offline cache.
  func upNextRaw() async throws -> (UpNext, Data) {
    let data = try await sendData(.get, "/v1/up-next")
    guard let value = try? JSONDecoder().decode(UpNext.self, from: data) else { throw TavshilAPIError.badResponse }
    return (value, data)
  }

  // MARK: -

  enum Method: String { case get = "GET", patch = "PATCH" }

  private func send<T: Decodable>(_ method: Method, _ path: String, body: Data? = nil) async throws -> T {
    let data = try await sendData(method, path, body: body)
    do {
      return try JSONDecoder().decode(T.self, from: data)
    } catch {
      throw TavshilAPIError.badResponse
    }
  }

  private func sendData(_ method: Method, _ path: String, body: Data? = nil) async throws -> Data {
    let base = credentials.apiUrl.hasSuffix("/") ? String(credentials.apiUrl.dropLast()) : credentials.apiUrl
    guard let url = URL(string: base + path) else { throw TavshilAPIError.badResponse }
    var req = URLRequest(url: url, timeoutInterval: timeout)
    req.httpMethod = method.rawValue
    req.setValue("Bearer \(credentials.key)", forHTTPHeaderField: "Authorization")
    req.setValue("application/json", forHTTPHeaderField: "Accept")
    if let body {
      req.httpBody = body
      req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    }
    let data: Data
    let response: URLResponse
    do {
      (data, response) = try await session.data(for: req)
    } catch {
      throw TavshilAPIError.offline
    }
    guard let http = response as? HTTPURLResponse else { throw TavshilAPIError.badResponse }
    if http.statusCode == 401 {
      // The key was revoked (signed out on the phone, or removed in settings): forget it everywhere we can.
      CredentialStore.clear()
      ShoppingCache.clear()
      throw TavshilAPIError.signedOut
    }
    guard (200..<300).contains(http.statusCode) else { throw TavshilAPIError.server(http.statusCode) }
    return data
  }
}

import Foundation
#if canImport(Darwin)
import Darwin
#endif

/// "Local network only": which addresses count as home.
public enum LocalNetwork {
    /// Private IPv4 (10/8, 172.16/12, 192.168/16), link-local (169.254/16),
    /// IPv6 link-local (fe80::/10) and unique local (fc00::/7), and `.local` names.
    /// An IPv6 zone suffix (`fe80::1%en0`) is ignored.
    public static func isLocal(_ host: String) -> Bool {
        let address = host.split(separator: "%", maxSplits: 1).first.map(String.init) ?? host
        if address.lowercased().hasSuffix(".local") { return true }

        var v4 = in_addr()
        if inet_pton(AF_INET, address, &v4) == 1 {
            let b = withUnsafeBytes(of: v4.s_addr) { Array($0) }
            return b[0] == 10
                || (b[0] == 172 && (16...31).contains(b[1]))
                || (b[0] == 192 && b[1] == 168)
                || (b[0] == 169 && b[1] == 254)
        }

        var v6 = in6_addr()
        if inet_pton(AF_INET6, address, &v6) == 1 {
            let b = withUnsafeBytes(of: v6) { Array($0) }
            return (b[0] == 0xfe && (b[1] & 0xc0) == 0x80) || (b[0] & 0xfe) == 0xfc
        }
        return false
    }

    /// An ICE candidate is sent or accepted only if it's `host` and its address is local.
    /// `sdp` is the `candidate:…` line (with or without a leading `a=`).
    public static func isAllowedCandidate(_ sdp: String) -> Bool {
        guard let parsed = parseCandidate(sdp) else { return false }
        return parsed.type == "host" && isLocal(parsed.address)
    }

    /// Removes non-local `a=candidate:` lines from a received SDP: candidates can also come inside
    /// the offer or the answer, not just on their own.
    public static func filterSDP(_ sdp: String) -> String {
        let lines = sdp.components(separatedBy: "\r\n")
        return lines.filter { line in
            !line.hasPrefix("a=candidate:") || isAllowedCandidate(line)
        }.joined(separator: "\r\n")
    }

    /// Address and type of a `candidate:<foundation> <component> <protocol> <priority> <address> <port> typ <type> …` line.
    public static func parseCandidate(_ sdp: String) -> (address: String, type: String)? {
        var line = sdp.trimmingCharacters(in: .whitespacesAndNewlines)
        if line.hasPrefix("a=") { line.removeFirst(2) }
        guard line.hasPrefix("candidate:") else { return nil }
        let fields = line.split(separator: " ").map(String.init)
        guard fields.count >= 8, fields[6] == "typ" else { return nil }
        return (fields[4], fields[7])
    }
}

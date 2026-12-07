import SwiftUI

/// "About": the notice that this isn't a medical device, what happens to data, the source code and the licenses.
struct AboutView: View {
    @Environment(\.dismiss) private var dismiss

    private var version: String {
        let info = Bundle.main.infoDictionary
        let short = info?["CFBundleShortVersionString"] as? String ?? "?"
        let build = info?["CFBundleVersion"] as? String ?? "?"
        return "\(short) (\(build))"
    }

    private static let repository = URL(string: "https://github.com/manupm87/baby-monitor")!
    private static let license = URL(string: "https://github.com/manupm87/baby-monitor/blob/main/LICENSE.md")!

    var body: some View {
        NavigationStack {
            List {
                Section {
                    header
                }
                .listRowBackground(Color.clear)
                Section {
                    Text("It’s an aid for hearing and seeing your baby from another room. It isn’t a medical device or a certified safety device, and it doesn’t replace watching over your baby.")
                } header: {
                    Text("Notice")
                }
                Section {
                    Text("Video and sound go directly from one phone to another over your home Wi-Fi, encrypted. They don’t pass through any server or leave your network.")
                    Text("Nothing is recorded except the photos and videos you take, which are saved to your Photos app.")
                    Text("The app has no accounts, ads, or analytics. The QR code key stays in each phone’s keychain.")
                } header: {
                    Text("Privacy")
                }
                Section {
                    Text("The code is public, so anyone can check what it does.")
                    Link(destination: Self.repository) {
                        LabeledContent("Source Code") {
                            Image(systemName: "arrow.up.right.square").accessibilityHidden(true)
                        }
                    }
                    .accessibilityHint(Text(verbatim: "github.com/manupm87/baby-monitor"))
                    Link(destination: Self.license) {
                        LabeledContent("License") {
                            Text(verbatim: "PolyForm Noncommercial 1.0.0")
                        }
                    }
                }
                Section {
                    NavigationLink {
                        LicenseView(name: "WebRTC", text: Licenses.webRTC)
                    } label: {
                        Text(verbatim: "WebRTC")
                    }
                } header: {
                    Text("Third-Party Licenses")
                }
                Section {
                    LabeledContent("Version", value: version)
                    Text(verbatim: "© 2026 Dobra Tech Labs SL")
                        .foregroundStyle(Palette.muted)
                }
            }
            .navigationTitle("About")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }

    /// The app's mark and name.
    private var header: some View {
        VStack(spacing: 10) {
            Group {
                if let icon = UIImage(named: "AppIcon") {
                    Image(uiImage: icon).resizable()
                } else {
                    Image(systemName: "moon.stars.fill").resizable().scaledToFit().padding(18)
                        .foregroundStyle(Palette.accent)
                        .background(Palette.surface)
                }
            }
            .frame(width: 88, height: 88)
            .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
            .accessibilityHidden(true)
            Text(verbatim: "Nana Baby Monitor")
                .font(.title2.weight(.semibold))
                .multilineTextAlignment(.center)
                .accessibilityAddTraits(.isHeader)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 4)
    }
}

private struct LicenseView: View {
    let name: String
    let text: String

    var body: some View {
        ScrollView {
            Text(text)
                .font(.footnote.monospaced())
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding()
        }
        .navigationTitle(name)
        .navigationBarTitleDisplayMode(.inline)
    }
}

enum Licenses {
    /// From https://github.com/stasel/WebRTC (LICENSE.md): the packaging's license and Google WebRTC's.
    static let webRTC = """
    BSD 3-Clause License

    Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

    1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

    2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

    3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

    THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.


    Google WebRTC
    Copyright (c) 2011, The WebRTC project authors. All rights reserved.

    Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

      * Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

      * Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

      * Neither the name of Google nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

    THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
    """
}

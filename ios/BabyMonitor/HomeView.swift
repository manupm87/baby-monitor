import BabyMonitorKit
import SwiftUI

struct HomeView: View {
    @Environment(AppModel.self) private var model
    @State private var pairing = false
    @State private var confirmUnpair = false

    var body: some View {
        VStack(spacing: 20) {
            Spacer()
            Text("Monitor de bebé")
                .font(.system(.largeTitle, design: .serif))
                .foregroundStyle(Palette.foreground)
            Text("Vídeo y sonido solo por la wifi de casa.")
                .foregroundStyle(Palette.muted)
            Spacer()

            Button {
                if model.house == nil { pairing = true } else { model.openViewer() }
            } label: {
                choice("Espectador", detail: model.house == nil ? "Primero, escanea el QR de la cámara" : "Ver y oír al bebé",
                       symbol: "eye")
            }
            Button {
                model.openCamera()
            } label: {
                choice("Cámara", detail: "Este dispositivo se queda con el bebé", symbol: "video")
            }

            if let problem = model.linkProblem {
                Text(problem)
                    .foregroundStyle(Palette.alert)
                    .multilineTextAlignment(.center)
            }
            Spacer()
            if model.house != nil {
                Button("Desvincular este dispositivo") { confirmUnpair = true }
                    .foregroundStyle(Palette.muted)
                    .font(.footnote)
            }
            Text("Es una ayuda hecha en casa, no un dispositivo de seguridad certificado.")
                .font(.footnote)
                .foregroundStyle(Palette.muted)
                .multilineTextAlignment(.center)
        }
        .padding(24)
        .sheet(isPresented: $pairing) { PairSheet() }
        .confirmationDialog("¿Desvincular este dispositivo?", isPresented: $confirmUnpair, titleVisibility: .visible) {
            Button("Desvincular", role: .destructive) { model.unpair() }
        } message: {
            Text("Borra el código de emparejamiento solo de este dispositivo. Para volver a ver, hay que escanear de nuevo el QR de la cámara.")
        }
    }

    private func choice(_ title: String, detail: String, symbol: String) -> some View {
        HStack(spacing: 16) {
            Image(systemName: symbol)
                .font(.title2)
                .frame(width: 44)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.title3.weight(.semibold))
                Text(detail).font(.subheadline).foregroundStyle(Palette.muted)
            }
            .multilineTextAlignment(.leading)
            Spacer()
        }
        .foregroundStyle(Palette.foreground)
        .padding(18)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 18))
    }
}

/// Vincular un espectador: escanear el QR de la cámara o pegar el enlace.
struct PairSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var invalid = false

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                QRScannerView { value in
                    if let key = PairingLink.key(from: value) { done(key) }
                }
                .aspectRatio(1, contentMode: .fit)
                .clipShape(RoundedRectangle(cornerRadius: 18))
                Text("Apunta al QR de la cámara: en ella, «Añadir espectador».")
                    .foregroundStyle(Palette.muted)
                    .multilineTextAlignment(.center)
                TextField("O pega aquí el enlace", text: $text)
                    .textFieldStyle(.roundedBorder)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                if invalid {
                    Text("Ese enlace no vale.").foregroundStyle(Palette.alert)
                }
                Button("Vincular") {
                    if let key = PairingLink.key(from: text) { done(key) } else { invalid = true }
                }
                .buttonStyle(.borderedProminent)
                Spacer()
            }
            .padding()
            .navigationTitle("Vincular")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Cerrar") { dismiss() } }
        }
    }

    private func done(_ key: HouseKey) {
        model.pair(with: key)
        dismiss()
        model.openViewer()
    }
}

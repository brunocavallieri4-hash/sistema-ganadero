// App de iPhone: abre la página de Rodeo a pantalla completa. El sistema y el trabajo sin señal son los de la página.
import UIKit
import WebKit

let INICIO = URL(string: "https://sistema-ganadero-three.vercel.app/")!
let MONTE = UIColor(red: 0x1b / 255, green: 0x32 / 255, blue: 0x14 / 255, alpha: 1)

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?

  func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    window = UIWindow(frame: UIScreen.main.bounds)
    window?.rootViewController = Pantalla()
    window?.makeKeyAndVisible()
    return true
  }
}

final class Pantalla: UIViewController, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler {
  private var web: WKWebView!
  private var descargas: [WKDownload: URL] = [:]

  override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = MONTE

    let config = WKWebViewConfiguration()
    // Solo la página propia: así iOS permite que guarde las pantallas para abrir sin señal.
    config.limitsNavigationsToAppBoundDomains = true
    config.websiteDataStore = .default()
    // En la app no existe window.print(): se reemplaza por la impresión de iOS.
    config.userContentController.add(self, name: "imprimir")
    config.userContentController.addUserScript(WKUserScript(
      source: "window.print = () => window.webkit.messageHandlers.imprimir.postMessage(1);",
      injectionTime: .atDocumentStart, forMainFrameOnly: true))

    web = WKWebView(frame: .zero, configuration: config)
    web.navigationDelegate = self
    web.uiDelegate = self
    web.allowsBackForwardNavigationGestures = true
    web.isOpaque = false
    web.backgroundColor = MONTE
    web.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(web)
    NSLayoutConstraint.activate([
      web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
      web.bottomAnchor.constraint(equalTo: view.bottomAnchor),
      web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      web.trailingAnchor.constraint(equalTo: view.trailingAnchor),
    ])
    web.load(URLRequest(url: INICIO))
  }

  // Enlaces a otros sitios (fuentes de precios) se abren en Safari.
  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    if action.shouldPerformDownload { return decisionHandler(.download) }
    if let url = action.request.url, url.host != INICIO.host, url.scheme?.hasPrefix("http") == true {
      UIApplication.shared.open(url)
      return decisionHandler(.cancel)
    }
    decisionHandler(.allow)
  }

  func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
    let adjunto = ((response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition") ?? "").contains("attachment")
    decisionHandler(adjunto || !response.canShowMIMEType ? .download : .allow)
  }

  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let url = action.request.url { UIApplication.shared.open(url) }
    return nil
  }

  // Si la página no carga (sin señal y sin abrirla antes), lo avisa y reintenta.
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    avisar("No se pudo abrir Rodeo. La primera vez hace falta señal.", reintentar: true)
  }

  // Excel del stock: se guarda y se ofrece para compartir o guardar en Archivos.
  func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
  func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

  func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
    let carpeta = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try? FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)
    let destino = carpeta.appendingPathComponent(suggestedFilename)
    descargas[download] = destino
    completionHandler(destino)
  }

  func downloadDidFinish(_ download: WKDownload) {
    guard let archivo = descargas.removeValue(forKey: download) else { return }
    let hoja = UIActivityViewController(activityItems: [archivo], applicationActivities: nil)
    hoja.popoverPresentationController?.sourceView = view
    present(hoja, animated: true)
  }

  func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
    descargas.removeValue(forKey: download)
    avisar("No se pudo descargar el archivo.", reintentar: false)
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    let impresion = UIPrintInteractionController.shared
    impresion.printFormatter = web.viewPrintFormatter()
    impresion.present(animated: true)
  }

  // alert, confirm y prompt de la página.
  func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
    let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
    a.addAction(UIAlertAction(title: "Aceptar", style: .default) { _ in completionHandler() })
    present(a, animated: true)
  }

  func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
    let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
    a.addAction(UIAlertAction(title: "Cancelar", style: .cancel) { _ in completionHandler(false) })
    a.addAction(UIAlertAction(title: "Aceptar", style: .default) { _ in completionHandler(true) })
    present(a, animated: true)
  }

  func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
    let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
    a.addTextField { $0.text = defaultText }
    a.addAction(UIAlertAction(title: "Cancelar", style: .cancel) { _ in completionHandler(nil) })
    a.addAction(UIAlertAction(title: "Aceptar", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
    present(a, animated: true)
  }

  private func avisar(_ texto: String, reintentar: Bool) {
    guard presentedViewController == nil else { return }
    let a = UIAlertController(title: nil, message: texto, preferredStyle: .alert)
    if reintentar {
      a.addAction(UIAlertAction(title: "Reintentar", style: .default) { [weak self] _ in self?.web.load(URLRequest(url: INICIO)) })
    } else {
      a.addAction(UIAlertAction(title: "Aceptar", style: .default))
    }
    present(a, animated: true)
  }
}

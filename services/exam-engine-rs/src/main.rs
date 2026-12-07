use exam_engine::server::{build_router, AppState};
use tokio::net::TcpListener;

#[tokio::main]
async fn main() {
    let state = AppState::from_env();
    let app = build_router(state);

    let port = std::env::var("PORT").unwrap_or_else(|_| "8000".to_string());
    let addr = format!("0.0.0.0:{port}");
    let listener = TcpListener::bind(&addr)
        .await
        .expect("Falha ao abrir porta TCP do exam-engine");

    println!("[exam-engine-rs] Ouvindo em http://{addr}");
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("Falha no servidor HTTP Axum");
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
}

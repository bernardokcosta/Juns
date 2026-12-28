//! O que viaja entre o servidor e cada pessoa, 128 vezes por segundo em cada sentido.

pub mod bytes;
pub mod client;
pub mod inbox;
pub mod packets;
pub mod sender;
#[cfg(test)]
mod tests;

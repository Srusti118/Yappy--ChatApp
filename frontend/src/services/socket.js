import { io } from 'socket.io-client'
import { API_BASE_URL } from './api'

let socket = null
let heartbeatTimer = null

export function getSocket() {
  return socket
}

export function connectSocket() {
  if (socket && socket.connected) {
    return socket
  }

  if (socket) {
    socket.connect()
    return socket
  }

  socket = io(API_BASE_URL, {
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 8000,
  })

  socket.on('connect', () => {
    if (heartbeatTimer) clearInterval(heartbeatTimer)
    heartbeatTimer = setInterval(() => {
      if (socket?.connected) {
        socket.emit('presence:heartbeat')
      }
    }, 25000)
  })

  socket.on('disconnect', () => {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer)
      heartbeatTimer = null
    }
  })

  return socket
}

export function disconnectSocket() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }
  if (socket) {
    socket.disconnect()
    socket = null
  }
}

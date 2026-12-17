import 'dotenv/config'
import http from 'http'
import mongoose from 'mongoose'
import connectDb from './config/db.js'

const PORT = process.env.PORT || 3000

async function startServer() {
  await connectDb()

  const { default: app } = await import('./app.js')
  const { initializeSocket } = await import('./socket/index.js')
  const httpServer = http.createServer(app)

  initializeSocket(httpServer, app)

  httpServer.listen(PORT, () => {
    console.log(`Yappy Chat API + Socket.IO running on http://localhost:${PORT}`)
  })

  const shutdown = (signal) => {
    console.log(`${signal} received. Shutting down gracefully...`)
    const forceExit = setTimeout(() => {
      console.error('Forced shutdown after timeout')
      process.exit(1)
    }, 10000)
    forceExit.unref()

    const io = app.get('io')
    if (io) {
      io.close()
    }

    httpServer.close(async () => {
      await mongoose.connection.close().catch(() => {})
      process.exit(0)
    })
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Promise Rejection:', reason)
})

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error)
  process.exit(1)
})

startServer().catch((error) => {
  console.error('Failed to start Chat API')
  console.error(error.message)

  if (error.code === 'ECONNREFUSED' && error.syscall === 'querySrv') {
    console.error('MongoDB Atlas SRV DNS lookup was refused.')
    console.error('Try adding MONGODB_DNS_SERVERS=8.8.8.8,1.1.1.1 to backend/.env.')
  }

  process.exit(1)
})

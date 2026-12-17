FROM node:20-alpine

WORKDIR /app

ENV NODE_ENV=production

# Copy dependency configs first to leverage Docker layer caching
COPY package*.json ./

RUN npm ci --omit=dev

# Copy the rest of the application files
COPY . .

# Expose backend port
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

# Start server using the start script
CMD ["npm", "start"]

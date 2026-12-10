FROM node:20-alpine

WORKDIR /app

# Копируем манифесты и ставим все зависимости (dev-зависимости нужны для сборки)
COPY package*.json ./
RUN npm ci

# Копируем исходники и tsconfig, затем собираем
COPY tsconfig.json ./
COPY src/ ./src/
RUN npm run build

# Оставляем в образе только production-зависимости
RUN npm prune --omit=dev

# Создаём рабочие директории и передаём владение пользователю node
RUN mkdir -p /app/input /app/output/ok /app/output/err /app/output/proc /app/logs \
    && chown -R node:node /app

# Запуск от непривилегированного пользователя
USER node
CMD ["node", "dist/main.js"]

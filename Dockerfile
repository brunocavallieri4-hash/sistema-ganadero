FROM node:26-slim
WORKDIR /app
COPY package.json *.js ./
COPY public ./public
ENV CARPETA_DATOS=/datos TZ=America/Argentina/Buenos_Aires
CMD ["node", "servidor.js"]

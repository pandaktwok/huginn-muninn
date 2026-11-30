import axios from 'axios';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('cultural_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    // Cada projeto tem o seu banco: o backend precisa saber de qual projeto é a requisição.
    const project = localStorage.getItem('cultural_project');
    if (project) {
      try {
        config.headers['X-Project'] = JSON.parse(project).slug;
      } catch {}
    }
  }
  return config;
});

/** Endereço do Janus, que é quem faz o login e abre este app. */
export const JANUS_URL = process.env.NEXT_PUBLIC_JANUS_URL || 'http://localhost:3000';

export function isOnline(): boolean {
  if (typeof window === 'undefined') return true;
  return navigator.onLine;
}

/** Origem do backend (sem o sufixo /api), usada para carregar arquivos estáticos como as logos. */
export const API_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, '');

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/** true si el módulo pertenece a alguno de los paquetes indicados (rutas POSIX o Windows). */
const fromPackages = (packages: string[]) => (id: string) => {
  const path = id.replaceAll('\\', '/')
  return packages.some((pkg) => path.includes(`/node_modules/${pkg}`))
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173 },
  build: {
    rolldownOptions: {
      output: {
        // Separa las dependencias grandes para que cacheen de forma independiente.
        codeSplitting: {
          groups: [
            {
              name: 'vendor-charts',
              test: fromPackages(['recharts/', 'd3-', 'victory-vendor/', '@reduxjs/', 'immer/', 'reselect/', 'redux/']),
              priority: 30,
            },
            { name: 'vendor-supabase', test: fromPackages(['@supabase/']), priority: 20 },
            {
              name: 'vendor-react',
              test: fromPackages(['react/', 'react-dom/', 'react-router/', 'scheduler/', 'cookie/', 'set-cookie-parser/']),
              priority: 10,
            },
          ],
        },
      },
    },
  },
})

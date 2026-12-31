import { createApp } from 'vue'
import { createPinia } from 'pinia'
import router from './router'
import App from './App.vue'
import { installSessionRedirect } from './auth/session'
import { installSessionRecovery } from './auth/sessionRecovery'
import { installSessionKeepAlive } from './auth/sessionKeepAlive'
import './assets/main.css'
import './assets/chat-liquid-glass.css'

const app = createApp(App)
app.use(createPinia())
installSessionRedirect(() => router.replace('/'))
app.use(router)
installSessionRecovery()
installSessionKeepAlive()
app.mount('#app')

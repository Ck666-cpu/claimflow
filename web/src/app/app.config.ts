import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideApiConfiguration } from './api/api-configuration';
import { routes } from './app.routes';
import { AuthService } from './core/auth.service';
import { problemInterceptor, userIdInterceptor } from './core/interceptors';
import { DEMO_MODE, demoBackendInterceptor } from './demo/demo-mode';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Read /config.json and restore a signed-in user before the first route guard runs
    provideAppInitializer(() => inject(AuthService).init()),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(
      withInterceptors([
        userIdInterceptor,
        problemInterceptor,
        // Demo build only: answer /api from the in-browser backend (static hosting, no services)
        ...(DEMO_MODE ? [demoBackendInterceptor] : []),
      ]),
    ),
    // Same origin: the dev server proxies /api to the services (proxy.conf.json), so no CORS
    provideApiConfiguration(''),
  ],
};

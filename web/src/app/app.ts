import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SessionService } from './core/session.service';
import { AuthService } from './core/auth.service';
import { ROLE_LABELS } from './core/users';
import { DEMO_MODE, DemoStore } from './demo/demo-mode';
import { ErrorBannerComponent } from './layout/error-banner.component';
import { NotificationsBellComponent } from './layout/notifications-bell.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, ErrorBannerComponent, NotificationsBellComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly session = inject(SessionService);
  protected readonly auth = inject(AuthService);
  protected readonly roleLabels = ROLE_LABELS;
  protected readonly demo = DEMO_MODE;
  private readonly demoStore = DEMO_MODE ? inject(DemoStore) : null;

  protected resetDemo(): void {
    if (confirm('Reset the demo? All claims you created or changed in this browser are removed.')) {
      this.demoStore?.reset();
    }
  }
}

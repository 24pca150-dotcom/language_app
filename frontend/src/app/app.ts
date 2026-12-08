import { Component, signal, inject, OnInit, computed, effect, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterOutlet, RouterLink, RouterLinkActive, Router, NavigationEnd } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from './services/auth';
import { NotificationService } from './services/notification.service';
import { LoaderService } from './services/loader.service';
import { HttpClient } from '@angular/common/http';
import { environment } from '../environments/environment';

import { CloudTransitionComponent } from './components/cloud-transition/cloud-transition';
import { LearnerShellService } from './services/learner-shell.service';
import { NotificationBellComponent } from './components/notification-bell/notification-bell';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive, TranslateModule, CloudTransitionComponent, NotificationBellComponent],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App implements OnInit {
  protected readonly title = signal('Language Management System');

  private translate = inject(TranslateService);
  protected authService = inject(AuthService);
  protected notificationService = inject(NotificationService);
  public loaderService = inject(LoaderService);
  private http = inject(HttpClient);
  private router = inject(Router);
  protected learnerShell = inject(LearnerShellService);

  currentLang = signal('en');
  isSidebarOpen = signal(false);
  tenantBranding = signal<any>(null);
  isAdventureView = signal(false);
  currentPath = signal('');

  // Re-load the branding after every login / logout, not only when the app first opens
  private brandingOnLogin = effect(() => {
    this.authService.currentUser();
    untracked(() => this.loadBranding());
  });

  /** "My Courses" stays highlighted while a course is open in the player. */
  isCoursesActive = computed(() => {
    const path = this.currentPath();
    return path === '/learn/courses' || path.startsWith('/learn/play/') || /^\/learn\/\d+/.test(path);
  });

  userInitial(): string {
    const name: string = this.authService.getUser()?.name || 'L';
    return name.trim().charAt(0).toUpperCase() || 'L';
  }

  ngOnInit() {
    const savedLang = localStorage.getItem('userLang') || 'en';
    this.translate.setDefaultLang('en');
    this.translate.use(savedLang);
    this.currentLang.set(savedLang);

    // Initial check for adventure layout
    this.checkRoute(this.router.url);

    // Subscribe to future navigation events for adventure layout
    this.router.events.subscribe(event => {
      if (event instanceof NavigationEnd) {
        this.checkRoute(event.urlAfterRedirects || event.url);
      }
    });
  }

  /** Loads the school name and colours for whoever is logged in. */
  private loadBranding() {
    const user = this.authService.getUser();
    const tenantCode = this.authService.getTenantCode();
    if (user && user.tenant_id && tenantCode) {
      this.http.get<any>(`${environment.apiUrl}/tenants/brand/${tenantCode}`).subscribe({
        next: (brand) => {
          this.tenantBranding.set(brand);
          const root = document.documentElement;
          if (brand.primary_color) {
            root.style.setProperty('--primary-color', brand.primary_color);
          }
          if (brand.secondary_color) {
            root.style.setProperty('--secondary-color', brand.secondary_color);
          }
          localStorage.setItem('tenant_branding', JSON.stringify(brand));
        },
        error: () => {
          // Fallback to local storage if API call fails
          const savedBranding = localStorage.getItem('tenant_branding');
          if (savedBranding) {
            try {
              const brand = JSON.parse(savedBranding);
              this.tenantBranding.set(brand);
              const root = document.documentElement;
              if (brand.primary_color) {
                root.style.setProperty('--primary-color', brand.primary_color);
              }
              if (brand.secondary_color) {
                root.style.setProperty('--secondary-color', brand.secondary_color);
              }
            } catch (e) {
              console.error('Failed to parse saved branding', e);
            }
          }
        }
      });
    } else {
      // Clear branding if no tenant (e.g. super admin)
      this.tenantBranding.set(null);
      localStorage.removeItem('tenant_branding');
      const root = document.documentElement;
      root.style.removeProperty('--primary-color');
      root.style.removeProperty('--secondary-color');
    }
  }

  private checkRoute(url: string) {
    const path = url.split('?')[0];
    this.currentPath.set(path);
    this.learnerShell.close();
    const isAdv = (
      path === '/learn' || 
      path.startsWith('/learn/') || 
      path.startsWith('/assessments/play') ||
      path === '/dashboard' ||
      path.startsWith('/dashboard')
    );
    this.isAdventureView.set(isAdv);
    
    if (typeof document !== 'undefined') {
      if (isAdv) {
        document.body.classList.add('adventure-view');
      } else {
        document.body.classList.remove('adventure-view');
      }
    }
  }

  logout() {
    this.authService.logout().subscribe({
      complete: () => {
        localStorage.removeItem('tenant_branding');
        const root = document.documentElement;
        root.style.removeProperty('--primary-color');
        root.style.removeProperty('--secondary-color');
        this.closeSidebar();
        window.location.href = '/login';
      },
      error: () => {
        this.authService.clearSession();
        localStorage.removeItem('tenant_branding');
        const root = document.documentElement;
        root.style.removeProperty('--primary-color');
        root.style.removeProperty('--secondary-color');
        this.closeSidebar();
        window.location.href = '/login';
      }
    });
  }

  toggleSidebar() {
    this.isSidebarOpen.update(v => !v);
  }

  closeSidebar() {
    this.isSidebarOpen.set(false);
  }

  switchLanguage(event: Event) {
    const lang = (event.target as HTMLSelectElement).value;
    this.translate.use(lang);
    localStorage.setItem('userLang', lang);
    this.currentLang.set(lang);
  }
}
import { Fragment } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

interface NavItem {
  to: string
  label: string
  children?: { to: string; label: string }[]
}

const navItems: NavItem[] = [
  { to: '/', label: 'Dashboard' },
  { to: '/games', label: 'Game List' },
  { to: '/collection', label: 'Collection', children: [{ to: '/collection/copies', label: 'Copies' }] },
  { to: '/achievements', label: 'Achievements' },
  { to: '/sales', label: 'Sales' },
]

export function AppLayout() {
  const { logout } = useAuth()
  const { pathname } = useLocation()
  // A section's sub-pages (e.g. Game List → Imports) only show while you're in that section.
  const inSection = (to: string) => to !== '/' && (pathname === to || pathname.startsWith(`${to}/`))

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <h1>Game Tracker</h1>
        <nav>
          {navItems.map((item) => (
            <Fragment key={item.to}>
              <NavLink to={item.to} className={({ isActive }) => (isActive ? 'active' : '')} end>
                {item.label}
              </NavLink>
              {inSection(item.to) &&
                item.children?.map((child) => (
                  <NavLink
                    key={child.to}
                    to={child.to}
                    className={({ isActive }) => `sub-link${isActive ? ' active' : ''}`}
                    end
                  >
                    {child.label}
                  </NavLink>
                ))}
            </Fragment>
          ))}
        </nav>
        <button className="logout-btn" onClick={() => logout()}>
          Log out
        </button>
        <span className="app-version" title="App version">
          v{__APP_VERSION__}
        </span>
      </aside>
      <main className="content">
        <Outlet />
      </main>
    </div>
  )
}

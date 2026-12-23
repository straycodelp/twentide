import { DmApp } from './dm/DmApp.tsx';
import { PlayerApp } from './player/PlayerApp.tsx';
import { routeOf } from './route.ts';
import { AccountPage } from './service/AccountPage.tsx';
import { CampaignsPage } from './service/CampaignsPage.tsx';
import { RemoteDm } from './service/RemoteDm.tsx';
import { SignIn } from './service/SignIn.tsx';

export function App() {
  const route = routeOf(location.href, window.twentide !== undefined);
  switch (route.app) {
    case 'program':
      return window.twentide && <DmApp bridge={window.twentide} />;
    case 'player':
      return <PlayerApp />;
    case 'signIn':
      return <SignIn />;
    case 'campaigns':
      return <CampaignsPage />;
    case 'account':
      return <AccountPage />;
    case 'dm':
      return <RemoteDm slug={route.slug} />;
  }
}

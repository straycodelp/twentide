// The account signed in; whoever is not is sent to sign in.
import { useCallback, useEffect, useState } from 'react';
import { SIGN_IN_PAGE } from '../route.ts';
import { getAccount, type Account } from './api.ts';

export function useAccount() {
  const [account, setAccount] = useState<Account | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async (): Promise<void> => {
    setFailed(false);
    try {
      const found = await getAccount();
      if (found) setAccount(found);
      else location.replace(SIGN_IN_PAGE);
    } catch (failure) {
      console.warn(failure);
      setFailed(true);
    }
  }, []);
  useEffect(() => void load(), [load]);
  return { account, failed, load };
}

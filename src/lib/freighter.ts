// Freighter (Stellar browser wallet) connect + sign, testnet only.
// The secret key never leaves the extension: we build an unsigned tx,
// Freighter signs it after user approval, we submit the signed XDR.
// The API object is injectable so the flow is unit-testable without the
// extension installed; in the browser it defaults to @stellar/freighter-api.
import { NETWORK_PASSPHRASE } from './stellar.ts';

interface FreighterApiError { message?: string }
export interface FreighterApi {
  isConnected: () => Promise<{ isConnected: boolean; error?: FreighterApiError }>;
  requestAccess: () => Promise<{ address: string; error?: FreighterApiError }>;
  getNetworkDetails: () => Promise<{
    network: string; networkUrl: string; networkPassphrase: string; error?: FreighterApiError;
  }>;
  signTransaction: (
    xdr: string,
    opts?: { networkPassphrase?: string; address?: string },
  ) => Promise<{ signedTxXdr: string; signerAddress: string; error?: FreighterApiError }>;
}

/** Lazy-load the extension bridge only when the user clicks Freighter. */
async function realApi(): Promise<FreighterApi> {
  const mod = await import('@stellar/freighter-api');
  const api = (mod as { default?: unknown }).default ?? mod;
  return api as FreighterApi;
}

export type FreighterErrorCode =
  | 'FREIGHTER_NOT_INSTALLED'
  | 'FREIGHTER_WRONG_NETWORK'
  | 'FREIGHTER_REJECTED';

export class FreighterError extends Error {
  code: FreighterErrorCode;
  constructor(code: FreighterErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** True only for Stellar testnet passphrases — never sign mainnet here. */
export function isTestnetPassphrase(passphrase: string | undefined): boolean {
  return passphrase === NETWORK_PASSPHRASE;
}

/**
 * Connect: extension present -> user grants access -> network must be
 * testnet. Returns the wallet's public key. Throws FreighterError with a
 * stable code the UI translates.
 */
export async function connectFreighter(injected?: FreighterApi): Promise<string> {
  const api = injected ?? (await realApi());
  const conn = await api.isConnected().catch(() => ({ isConnected: false }));
  if (!conn.isConnected) {
    throw new FreighterError(
      'FREIGHTER_NOT_INSTALLED',
      'Freighter extension not detected. Install Freighter, set it to Testnet, then retry.',
    );
  }
  const access = await api.requestAccess();
  if (access.error || !access.address) {
    throw new FreighterError(
      'FREIGHTER_REJECTED',
      access.error?.message ?? 'Freighter access was not granted.',
    );
  }
  const net = await api.getNetworkDetails();
  if (!isTestnetPassphrase(net.networkPassphrase)) {
    throw new FreighterError(
      'FREIGHTER_WRONG_NETWORK',
      `Freighter is on "${net.network}", this demo is Stellar Testnet only. Switch network in Freighter, then retry.`,
    );
  }
  return access.address;
}

/** Ask Freighter to sign an unsigned tx XDR; returns signed XDR for submit. */
export async function signWithFreighter(
  unsignedXdr: string,
  address: string,
  injected?: FreighterApi,
): Promise<string> {
  const api = injected ?? (await realApi());
  const res = await api.signTransaction(unsignedXdr, {
    networkPassphrase: NETWORK_PASSPHRASE,
    address,
  });
  if (res.error || !res.signedTxXdr) {
    throw new FreighterError(
      'FREIGHTER_REJECTED',
      res.error?.message ?? 'Freighter did not sign the transaction.',
    );
  }
  if (res.signerAddress && res.signerAddress !== address) {
    throw new FreighterError(
      'FREIGHTER_REJECTED',
      'Freighter signed with a different account than the connected one.',
    );
  }
  return res.signedTxXdr;
}

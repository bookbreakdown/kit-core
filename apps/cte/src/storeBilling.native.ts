import Constants, { ExecutionEnvironment } from 'expo-constants';
import Purchases, { type PurchasesStoreProduct } from 'react-native-purchases';
import type { NativeStore } from '@libraryofages/shell';

// Configure with an identified customer and switch with logIn so the SDK never creates an anonymous account.
let configuredKey: string | null = null;

export const nativeStore: NativeStore | undefined = Constants.executionEnvironment === ExecutionEnvironment.StoreClient
  ? undefined
  : {
    async identify(apiKey, customerId) {
      if (configuredKey === null) {
        Purchases.configure({ apiKey, appUserID: customerId });
        configuredKey = apiKey;
      } else if (configuredKey !== apiKey) {
        throw new Error('Store configuration changed. Reopen the app and try again.');
      }
      if (await Purchases.getAppUserID() !== customerId) await Purchases.logIn(customerId);
      if (await Purchases.getAppUserID() !== customerId) throw new Error('The store could not connect to your account.');
    },
    async product(sku) {
      const products = await Purchases.getProducts([sku], Purchases.PRODUCT_CATEGORY.NON_SUBSCRIPTION);
      return products.find(product => product.identifier === sku) ?? null;
    },
    async purchase(product) {
      try {
        await Purchases.purchaseStoreProduct(product as PurchasesStoreProduct);
        return 'completed';
      } catch (error) {
        const failure = error as { userCancelled?: boolean; code?: string };
        if (failure.userCancelled || failure.code === Purchases.PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) return 'cancelled';
        if (failure.code === Purchases.PURCHASES_ERROR_CODE.PRODUCT_ALREADY_PURCHASED_ERROR) return 'already-owned';
        throw error;
      }
    },
    async restore() { await Purchases.restorePurchases(); },
  };

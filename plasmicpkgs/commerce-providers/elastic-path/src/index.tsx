import { registerCommerceProvider } from "./registerCommerceProvider";
import { registerShopperContext } from "./shopper-context/registerShopperContext";
import { registerEPAddToCartButton } from "./registerEPAddToCartButton";
import { registerEPCartProvider } from "./cart-provider/EPCartProvider";
import { registerEPBundleConfigurator } from "./registerEPBundleConfigurator";
import { registerEPMultiLocationStock } from "./registerEPMultiLocationStock";
import { registerEPProductVariantPicker } from "./registerEPProductVariantPicker";
import { registerEPCheckout } from "./registerCheckout";
import { registerEPVariationPicker } from "./variant-picker/EPVariationPicker";
import { registerEPVariationCase } from "./variant-picker/EPVariationCase";
import { registerEPVariationOptionList } from "./variant-picker/EPVariationOptionList";
import { registerEPVariationOptionSelect } from "./variant-picker/EPVariationOptionSelect";
import { registerEPVariationOptionRadioGroup } from "./variant-picker/EPVariationOptionRadioGroup";
import { registerEPVariationOptionTrigger } from "./variant-picker/EPVariationOptionTrigger";
import { registerEPVariationField } from "./variant-picker/EPVariationField";
import { registerEPVariationOptionField } from "./variant-picker/EPVariationOptionField";
import { registerEPStockProvider } from "./stock/EPStockProvider";
import { registerEPLocationPicker } from "./stock/EPLocationPicker";
import { registerEPLocationField } from "./stock/EPLocationField";
import { registerEPStockField } from "./stock/EPStockField";
import { registerEPCartField } from "./cart-drawer/EPCartField";
import { registerEPCartItemField } from "./cart-drawer/EPCartItemField";
import { registerEPCartItemImage } from "./cart-drawer/EPCartItemImage";
import { registerEPCartItemRemoveButton } from "./cart-drawer/EPCartItemRemoveButton";
import { registerEPCartItemQuantityButton } from "./cart-drawer/EPCartItemQuantityButton";
import { registerEPCartItemQuantityControl } from "./cart-drawer/EPCartItemQuantityControl";
import { registerEPCartItemQuantitySelect } from "./cart-drawer/EPCartItemQuantitySelect";
import { registerEPCartItemList } from "./cart-drawer/EPCartItemList";
import { registerEPCartDrawer, registerEPCartInline } from "./cart-drawer/EPCartDrawer";
import { registerEPCartPopover } from "./cart-drawer/EPCartPopover";
import { registerEPCartDrawerTrigger } from "./cart-drawer/EPCartDrawerTrigger";
import { registerEPBundleProvider } from "./bundle/composable/EPBundleProvider";
import { registerEPBundleComponentList } from "./bundle/composable/EPBundleComponentList";
import { registerEPBundleComponentField } from "./bundle/composable/EPBundleComponentField";
import { registerEPBundleOptionList } from "./bundle/composable/EPBundleOptionList";
import { registerEPBundleOptionField } from "./bundle/composable/EPBundleOptionField";
import { registerEPBundleOptionTrigger } from "./bundle/composable/EPBundleOptionTrigger";
import { registerEPBundleSelectionIndicator } from "./bundle/composable/EPBundleSelectionIndicator";
import { registerEPBundleOptionQuantityControl } from "./bundle/composable/EPBundleOptionQuantityControl";
import { registerEPBundleOptionQuantityButton } from "./bundle/composable/EPBundleOptionQuantityButton";
import { registerEPBundlePriceField } from "./bundle/composable/EPBundlePriceField";
import { registerEPBundleValidationErrors } from "./bundle/composable/EPBundleValidationErrors";
import { registerEPBundleVariationPicker } from "./bundle/composable/EPBundleVariationPicker";
import { registerEPBundleVariationOptionList } from "./bundle/composable/EPBundleVariationOptionList";
import { registerEPBundleVariationField } from "./bundle/composable/EPBundleVariationField";
import { registerEPBundleVariationOptionTrigger } from "./bundle/composable/EPBundleVariationOptionTrigger";
import { registerEPProductGrid } from "./product-discovery/EPProductGrid";
import { registerEPProductListProvider } from "./product-discovery/EPProductListProvider";
import { registerEPRelatedProductsProvider } from "./product-discovery/EPRelatedProductsProvider";
import { registerEPProductProvider } from "./product/EPProductProvider";
import { registerEPProductExtensionsProvider } from "./product-extensions/composable/EPProductExtensionsProvider";
import { registerEPProductExtensionTemplateList } from "./product-extensions/composable/EPProductExtensionTemplateList";
import { registerEPProductExtensionTemplateField } from "./product-extensions/composable/EPProductExtensionTemplateField";
import { registerEPProductExtensionFieldList } from "./product-extensions/composable/EPProductExtensionFieldList";
import { registerEPProductExtensionField } from "./product-extensions/composable/EPProductExtensionField";
import { registerEPProductField } from "./product-extensions/composable/EPProductField";
import { registerEPProductExtensionValue } from "./product-extensions/composable/EPProductExtensionValue";
import { registerEPSearchBox } from "./catalog-search/EPSearchBox";
import { registerEPSearchHits } from "./catalog-search/EPSearchHits";
import { registerEPSearchInfiniteHits } from "./catalog-search/EPSearchInfiniteHits";
import { registerEPRefinementList } from "./catalog-search/EPRefinementList";
import { registerEPHierarchicalMenu } from "./catalog-search/EPHierarchicalMenu";
import { registerEPRangeFilter } from "./catalog-search/EPRangeFilter";
import { registerEPSearchPagination } from "./catalog-search/EPSearchPagination";
import { registerEPSearchStats } from "./catalog-search/EPSearchStats";
import { registerEPSearchSortBy } from "./catalog-search/EPSearchSortBy";
import { registerEPClearRefinements } from "./catalog-search/EPClearRefinements";
import { registerEPCurrentRefinements } from "./catalog-search/EPCurrentRefinements";
import { registerEPSearchEmpty } from "./catalog-search/EPSearchEmpty";
import { registerEPSearchAutocomplete } from "./catalog-search/EPSearchAutocomplete";
import { registerEPSearchAutocompleteInput } from "./catalog-search/EPSearchAutocompleteInput";
import { registerEPSearchAutocompletePanel } from "./catalog-search/EPSearchAutocompletePanel";
import { registerEPSearchAutocompleteList } from "./catalog-search/EPSearchAutocompleteList";
import { registerEPCatalogSearchProvider } from "./catalog-search/EPCatalogSearchProvider";
import { registerEPAccountField } from "./account/EPAccountField";
import { registerEPAccountGate } from "./account/EPAccountGate";
import { registerEPAccountProvider } from "./account/EPAccountProvider";
import { registerEPAccountLoginFormProvider } from "./account/EPAccountLoginFormProvider";
import { registerEPAccountFormField } from "./account/EPAccountFormField";
import { registerEPAccountRegistrationFormProvider } from "./account/EPAccountRegistrationFormProvider";
import { registerEPAccountRegistrationField } from "./account/EPAccountRegistrationField";
import { registerEPAccountProfileFormProvider } from "./account/EPAccountProfileFormProvider";
import { registerEPAccountProfileField } from "./account/EPAccountProfileField";
import { registerEPAccountChangePasswordFormProvider } from "./account/EPAccountChangePasswordFormProvider";
import { registerEPAccountChangePasswordField } from "./account/EPAccountChangePasswordField";
import { registerEPAccountPasswordRecoveryRequestFormProvider } from "./account/EPAccountPasswordRecoveryRequestFormProvider";
import { registerEPAccountPasswordRecoveryRequestField } from "./account/EPAccountPasswordRecoveryRequestField";
import { registerEPAccountPasswordResetFormProvider } from "./account/EPAccountPasswordResetFormProvider";
import { registerEPAccountPasswordResetField } from "./account/EPAccountPasswordResetField";
import { registerEPAccountAddressField } from "./account/EPAccountAddressField";
import { registerEPAccountAddressList } from "./account/EPAccountAddressList";
import { registerEPAccountAddressProvider } from "./account/EPAccountAddressProvider";
import { registerEPAccountAddressFormField } from "./account/EPAccountAddressFormField";
import { registerEPAccountAddressFormProvider } from "./account/EPAccountAddressFormProvider";
import { registerEPAccountAddressDetailProvider } from "./account/EPAccountAddressDetailProvider";
import { registerEPAccountOrderList } from "./account/EPAccountOrderList";
import { registerEPAccountOrdersProvider } from "./account/EPAccountOrdersProvider";
import { registerEPAccountOrderItemList } from "./account/EPAccountOrderItemList";
import { registerEPAccountOrderDetailProvider } from "./account/EPAccountOrderDetailProvider";
import { Registerable } from "./registerable";

export * from "./registerCommerceProvider";
export {
  EpCommerceProvider,
  getEpCommerceContext,
  useEpCommerce,
} from "./shopper-context/EpCommerceContext";
export type {
  CurrencyDisplay,
  EpCommerce,
  EpCommerceProviderProps,
} from "./shopper-context/EpCommerceContext";
export * from "./registerEPAddToCartButton";
export {
  EPCartProvider,
  registerEPCartProvider,
  epCartProviderMeta,
} from "./cart-provider/EPCartProvider";
export { useEpCart } from "./cart-provider/use-ep-cart";
export type { UseEpCartReturn } from "./cart-provider/use-ep-cart";
export {
  epAddCartItem,
  epRemoveCartItem,
  epUpdateCartItem,
} from "./ep-server-functions/cart-mutations";
export type {
  Cart,
  CartItem,
  CartItemType,
  CartMeta,
  CartWithoutShipping,
} from "./types/cart";
export type { FormattedPrice } from "./utils/price";
export type { CartResponse } from "@epcc-sdk/sdks-shopper";
export type {
  EpAddCartItemInput,
  EpRemoveCartItemInput,
  EpUpdateCartItemInput,
} from "./ep-server-functions/cart-mutations";
export {
  epCartCacheKey,
  EP_CART_CACHE_KEY,
} from "./cart-provider/cache-keys";
export type { EpCartCacheKey } from "./cart-provider/cache-keys";
export * from "./registerEPBundleConfigurator";
export * from "./registerEPProductVariantPicker";
export * from "./registerEPMultiLocationStock";
export {
  EPProductProvider,
  registerEPProductProvider,
  epProductProviderMeta,
} from "./product/EPProductProvider";
export * from "./registerCheckout";
export * from "./checkout";
export * from "./registerable";
export * from "./variant-picker";
export * from "./stock";
export * from "./cart-drawer";
export * from "./bundle/composable";
export * from "./product-discovery";
export * from "./catalog-search";
export * from "./shopper-context";
export * from "./identity";
export * from "./product-extensions";
export * from "./account";

export function registerAll(loader?: Registerable) {
  // Global context
  registerCommerceProvider(loader);
  registerShopperContext(loader);

  // New composable variant picker
  // Register field/leaf components first so they're available as default slot content
  registerEPVariationField(loader);
  registerEPVariationOptionField(loader);
  registerEPVariationOptionTrigger(loader);
  registerEPVariationOptionList(loader);
  registerEPVariationOptionSelect(loader);
  registerEPVariationOptionRadioGroup(loader);
  registerEPVariationCase(loader);
  registerEPVariationPicker(loader);

  // Cart provider — exposes $ctx.cart to descendants
  registerEPCartProvider(loader);

  // Add to cart
  registerEPAddToCartButton(loader);

  // New composable stock components
  // Register field components first so they're available as default slot content
  registerEPLocationField(loader);
  registerEPStockField(loader);
  registerEPStockProvider(loader);
  registerEPLocationPicker(loader);

  // Composable cart drawer
  // Register field components first so they're available as default slot content
  registerEPCartField(loader);
  registerEPCartItemField(loader);
  registerEPCartItemImage(loader);
  registerEPCartItemRemoveButton(loader);
  registerEPCartItemQuantityButton(loader);
  registerEPCartItemQuantityControl(loader);
  registerEPCartItemQuantitySelect(loader);
  registerEPCartItemList(loader);
  registerEPCartDrawer(loader);
  registerEPCartInline(loader);
  registerEPCartPopover(loader);
  registerEPCartDrawerTrigger(loader);

  // Composable bundle configurator
  // Register field/leaf components first so they're available as default slot content
  registerEPBundleComponentField(loader);
  registerEPBundleOptionField(loader);
  registerEPBundleSelectionIndicator(loader);
  registerEPBundleOptionQuantityButton(loader);
  registerEPBundleVariationField(loader);
  registerEPBundleVariationOptionTrigger(loader);
  registerEPBundleVariationOptionList(loader);
  registerEPBundleVariationPicker(loader);
  registerEPBundleOptionQuantityControl(loader);
  registerEPBundleOptionTrigger(loader);
  registerEPBundleOptionList(loader);
  registerEPBundleComponentList(loader);
  registerEPBundlePriceField(loader);
  registerEPBundleValidationErrors(loader);
  registerEPBundleProvider(loader);

  // Product discovery — register grid first (child) then providers (parents)
  registerEPProductGrid(loader);
  registerEPProductListProvider(loader);
  registerEPRelatedProductsProvider(loader);
  registerEPProductProvider(loader);

  // Product extensions — register field/leaf components first so they're
  // available as default slot content in the parent components above them.
  registerEPProductExtensionField(loader);
  registerEPProductExtensionTemplateField(loader);
  registerEPProductExtensionFieldList(loader);
  registerEPProductExtensionTemplateList(loader);
  registerEPProductExtensionsProvider(loader);

  // Product extensions — register field/leaf components first so they're
  // available as default slot content in the parent components above them.
  registerEPProductExtensionField(loader);
  registerEPProductExtensionTemplateField(loader);
  registerEPProductExtensionFieldList(loader);
  registerEPProductExtensionTemplateList(loader);
  registerEPProductExtensionsProvider(loader);
  // Field-display components — pick one field by address (siblings to the iteration components above).
  registerEPProductField(loader);
  registerEPProductExtensionValue(loader);

  // Catalog search — register leaf/field components first, then repeaters, then provider
  registerEPSearchBox(loader);
  registerEPSearchStats(loader);
  registerEPSearchSortBy(loader);
  registerEPSearchHits(loader);
  registerEPSearchInfiniteHits(loader);
  registerEPRefinementList(loader);
  registerEPHierarchicalMenu(loader);
  registerEPRangeFilter(loader);
  registerEPSearchPagination(loader);
  registerEPClearRefinements(loader);
  registerEPCurrentRefinements(loader);
  registerEPSearchEmpty(loader);
  registerEPSearchAutocomplete(loader);
  registerEPSearchAutocompleteInput(loader);
  registerEPSearchAutocompletePanel(loader);
  registerEPSearchAutocompleteList(loader);
  registerEPCatalogSearchProvider(loader);

  // Legacy monolithic bundle configurator
  registerEPBundleConfigurator(loader);

  // Legacy monolithic variant picker (live, not deprecated)
  registerEPProductVariantPicker(loader);

  // Deprecated — kept registered because hostless publishing rejects a removed component
  registerEPMultiLocationStock(loader);

  // Account identity — register field/gate first so they're available as default slot content
  registerEPAccountField(loader);
  registerEPAccountGate(loader);
  registerEPAccountProvider(loader);
  registerEPAccountFormField(loader);
  registerEPAccountLoginFormProvider(loader);
  registerEPAccountRegistrationField(loader);
  registerEPAccountRegistrationFormProvider(loader);
  registerEPAccountProfileField(loader);
  registerEPAccountProfileFormProvider(loader);
  registerEPAccountChangePasswordField(loader);
  registerEPAccountChangePasswordFormProvider(loader);
  registerEPAccountPasswordRecoveryRequestField(loader);
  registerEPAccountPasswordRecoveryRequestFormProvider(loader);
  registerEPAccountPasswordResetField(loader);
  registerEPAccountPasswordResetFormProvider(loader);
  registerEPAccountAddressField(loader);
  registerEPAccountAddressList(loader);
  registerEPAccountAddressProvider(loader);
  registerEPAccountAddressFormField(loader);
  registerEPAccountAddressFormProvider(loader);
  registerEPAccountAddressDetailProvider(loader);
  registerEPAccountOrderList(loader);
  registerEPAccountOrdersProvider(loader);
  registerEPAccountOrderItemList(loader);
  registerEPAccountOrderDetailProvider(loader);

  // Checkout
  registerEPCheckout(loader);
}

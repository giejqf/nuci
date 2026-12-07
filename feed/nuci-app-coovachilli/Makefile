# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=coovachilli
NUCI_APP_TITLE:=NuCI app: CoovaChilli hotspot
NUCI_APP_DEPENDS:=+coova-chilli +coreutils-timeout +nftables-json +iptables-nft
NUCI_APP_EXTRA_DEPENDS:=nuci-base (>=0.5.0-r3), rpcd-mod-nuci (>=0.5.0-r2)
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk
define Package/$(PKG_NAME)/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || /usr/libexec/nuci/coovachilli-service remove
exit 0
endef
$(eval $(call BuildPackage,$(PKG_NAME)))

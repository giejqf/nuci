# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=crowdsec-firewall-bouncer
NUCI_APP_TITLE:=NuCI app: CrowdSec firewall bouncer
NUCI_APP_DEPENDS:=+crowdsec-firewall-bouncer +nftables-json +ca-bundle
NUCI_APP_EXTRA_DEPENDS:=nuci-base (>=0.5.0-r3)
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk
define Package/$(PKG_NAME)/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || /usr/libexec/nuci/crowdsec-controller remove
exit 0
endef
$(eval $(call BuildPackage,$(PKG_NAME)))

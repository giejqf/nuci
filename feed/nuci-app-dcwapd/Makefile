# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=dcwapd
NUCI_APP_TITLE:=NuCI app: dual-channel Wi-Fi
NUCI_APP_DEPENDS:=+dcwapd
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk
define Package/$(PKG_NAME)/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || /usr/libexec/nuci/dcwapd-controller remove
exit 0
endef
$(eval $(call BuildPackage,$(PKG_NAME)))

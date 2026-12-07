# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=dump1090
NUCI_APP_TITLE:=NuCI app: ADS-B receiver
NUCI_APP_DEPENDS:=+dump1090
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk

define Package/$(PKG_NAME)/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || /usr/libexec/nuci/dump1090-controller remove || exit 1
exit 0
endef

$(eval $(call BuildPackage,$(PKG_NAME)))

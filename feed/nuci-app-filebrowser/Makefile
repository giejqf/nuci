# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=filebrowser
NUCI_APP_TITLE:=NuCI app: File browser
NUCI_APP_DEPENDS:=+coreutils-timeout
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk

define Package/$(PKG_NAME)/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || /usr/libexec/nuci/filebrowser-cleanup || exit 1
exit 0
endef

$(eval $(call BuildPackage,$(PKG_NAME)))
